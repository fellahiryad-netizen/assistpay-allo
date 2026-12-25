import { db } from "@/lib/db";
import { jsonArrayHas, jsonList } from "@/lib/json-list";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { isSplit, remaining, settle, toPayable, type PayableInvoice } from "@/features/invoices/services/invoice-balance";
import { writeExtra } from "@/features/invoices/services/invoice-extra";
import { logAction } from "@/features/journal/services/journal-service";
import { allocatePayment } from "@/features/statement/lib/allocate";
import { fail, ok, type ActionResult } from "@/types";
import { formatDA, formatDate } from "@/utils/format";
import { sameBeneficiaryStrict } from "@/utils/text";

/** Paiement déjà fait (ligne créée au rapprochement) alors que des factures du même prestataire restent « en attente ». */
export interface SettlementCorrection {
  /** Identifiant de la ligne créée au rapprochement. */
  id: string;
  tiers: string;
  montant: number;
  date: string | null;
  envoi: string;
  /** Factures en attente qui recevraient le paiement. */
  targets: Array<{ numero: string; amount: number; remainingAfter: number }>;
  /** Part du virement qui ne correspond à aucune facture en attente. */
  leftover: number;
}

interface Found {
  created: PayableInvoice;
  targets: PayableInvoice[];
  allocations: Array<{ id: string; amount: number }>;
  leftover: number;
  envoiRef: string;
}

async function findCorrections(): Promise<Found[]> {
  const [createdRows, pendingRows, batches] = await Promise.all([
    db.invoice.findMany({ where: { sens: "DEBIT", status: "REGLE", numero: "", payroll: false } }),
    db.invoice.findMany({ where: { sens: "DEBIT", status: "EN_ATTENTE", payroll: false, archived: false, numero: { not: "" } } }),
    db.transferBatch.findMany({ select: { legacyId: true, ref: true } }),
  ]);
  const pending = pendingRows.map(toPayable).filter((invoice) => !isSplit(invoice) && remaining(invoice) > 0);
  const refOf = new Map(batches.map((batch) => [batch.legacyId, batch.ref]));
  const found: Found[] = [];
  const used = new Set<string>();
  for (const row of createdRows) {
    const created = toPayable(row);
    if (typeof created.extra.envoi !== "string" || !created.extra.envoi) continue;
    const envoi = typeof created.extra.envoi === "string" ? created.extra.envoi : "";
    if (!envoi || !created.tiers) continue;
    const mine = pending.filter((invoice) => !used.has(invoice.id) && sameBeneficiaryStrict(invoice.tiers, created.tiers));
    const split = allocatePayment(mine.map((invoice) => ({ id: invoice.id, remaining: remaining(invoice), dateFacture: invoice.dateFacture })), created.montant);
    if (split.allocations.length === 0) continue;
    for (const part of split.allocations) used.add(part.id);
    found.push({ created, targets: mine, allocations: split.allocations, leftover: split.leftover, envoiRef: String(refOf.get(envoi) ?? "") });
  }
  return found;
}

/** Paiements déjà effectués (virement rapproché) dont la facture du prestataire est restée « en attente ». */
export async function listSettlementCorrections(actor: AuthUser): Promise<ActionResult<SettlementCorrection[]>> {
  const guard = requireAccess(actor, "FFOUR");
  if (!guard.success) return guard;
  try {
    const found = await findCorrections();
    return ok(
      found.map((item) => ({
        id: item.created.id,
        tiers: item.created.tiers,
        montant: item.created.montant,
        date: item.created.dateOperation,
        envoi: item.envoiRef,
        targets: item.allocations.map((part) => {
          const target = item.targets.find((invoice) => invoice.id === part.id);
          return { numero: target?.numero ?? "", amount: part.amount, remainingAfter: Math.max(0, (target ? remaining(target) : 0) - part.amount) };
        }),
        leftover: item.leftover,
      })),
    );
  } catch (error) {
    console.error("[tresorerie] corrections de règlement :", error);
    return fail("Les paiements à corriger n'ont pas pu être calculés.", "DATABASE");
  }
}

/**
 * Corrige les paiements listés : le montant est enregistré en paiement (partiel ou total) sur les factures en attente du prestataire,
 * puis la ligne créée au rapprochement est annulée (ou ramenée à la part sans facture). Le relevé pointe alors vers les vraies factures.
 */
export async function applySettlementCorrections(actor: AuthUser, input: { ids: string[] }): Promise<ActionResult<{ corrected: number }>> {
  const guard = requireAccess(actor, "FFOUR", "EDIT");
  if (!guard.success) return guard;
  const access = requireAccess(actor, "RELEVE", "EDIT");
  if (!access.success) return access;
  try {
    const found = (await findCorrections()).filter((item) => input.ids.includes(item.created.id));
    let corrected = 0;
    for (const item of found) {
      const date = item.created.dateOperation ?? "";
      const refs: string[] = [];
      await db.$transaction(async (tx) => {
        for (const part of item.allocations) {
          const target = item.targets.find((invoice) => invoice.id === part.id);
          if (!target) continue;
          const change = settle(target, "tout", { date, mode: "VIREMENT", numero: item.envoiRef }, part.amount);
          await tx.invoice.update({
            where: { id: target.id },
            data: { status: change.status, dateOperation: change.status === "REGLE" ? new Date(`${date}T00:00:00.000Z`) : undefined, mode: "VIREMENT", cheque: change.cheque, extra: writeExtra({ ...change.extra, envoi: item.created.extra.envoi }), updatedById: actor.id },
          });
          refs.push(`${target.legacyId}:tout`);
        }
        const keep = item.leftover >= 0.5;
        await tx.invoice.update({
          where: { id: item.created.id },
          data: keep ? { montant: item.leftover, updatedById: actor.id } : { status: "ANNULE", extra: writeExtra({ ...item.created.extra, remplaceePar: refs.join(",") }), updatedById: actor.id },
        });
        const lines = await tx.bankStatementLine.findMany({ where: { invoiceRefs: jsonArrayHas(`${item.created.legacyId}:tout`) } });
        for (const line of lines) {
          const next = jsonList(line.invoiceRefs).flatMap((ref) => (ref === `${item.created.legacyId}:tout` ? [...refs, ...(keep ? [ref] : [])] : [ref]));
          await tx.bankStatementLine.update({ where: { id: line.id }, data: { invoiceRefs: [...new Set(next)] } });
        }
      });
      corrected += 1;
      await logAction(
        actor,
        "Paiement affecté aux factures en attente",
        `${item.created.tiers} – ${formatDA(item.created.montant)} – envoi ${item.envoiRef || "?"}${date ? ` – ${formatDate(date)}` : ""} → ${item.allocations.length} facture(s)`,
      );
    }
    return ok({ corrected });
  } catch (error) {
    console.error("[tresorerie] application des corrections :", error);
    return fail("La correction n'a pas pu être enregistrée.", "DATABASE");
  }
}
