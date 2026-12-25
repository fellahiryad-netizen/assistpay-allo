import { db } from "@/lib/db";
import { jsonArrayIsEmpty, jsonList } from "@/lib/json-list";
import { readRefund } from "@/features/refunds/lib/refunds";
import type { Prisma, PaymentRequest } from "@/generated/prisma/client";
import { requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import { invoiceMaps, linkedInvoices } from "@/features/payment-requests/services/payment-request-service";
import { creditLines, lotLabel, lotsForPayment, type LotLine } from "@/features/transfers/lib/lot-match";
import { fail, ok, type ActionResult } from "@/types";
import { fromIsoDate, toIsoDate } from "@/utils/dates";
import { formatDA } from "@/utils/format";
import { sameBeneficiaryStrict } from "@/utils/text";

const CATEGORY: Readonly<Record<string, string>> = {
  "Assistance routière": "Prestataire assistance routière",
  BDG: "Prestataire BDG",
  "Tiers payant": "Prestataire TPA",
};

/** Une demande de paiement sans débit fournisseur, et ce que la mise à niveau en ferait. */
export interface MissingDebit {
  id: string;
  ref: string;
  beneficiaire: string;
  montant: number;
  /** « creer » : nouveau débit ; « relier » : un débit identique existe déjà, il sera relié à la demande. */
  action: "creer" | "relier";
  /** Lots de virements retrouvés (vide si aucun). */
  lots: string;
  /** Date de virement retrouvée sur le relevé (ISO) ou null. */
  dateVirement: string | null;
}

interface Plan extends MissingDebit {
  request: PaymentRequest;
  existingId: string | null;
  lotsFound: LotLine[];
}

function extraOf(value: Prisma.JsonValue): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function buildPlans(): Promise<Plan[]> {
  const requests = await db.paymentRequest.findMany({ where: { status: { notIn: ["annulee", "rejetee"] }, invoiceIds: jsonArrayIsEmpty() }, orderBy: { num: "asc" } });
  if (requests.length === 0) return [];
  const [{ byLegacy, debitByNumber }, debits, lots, statement] = await Promise.all([
    invoiceMaps(requests),
    db.invoice.findMany({ where: { sens: "DEBIT" }, select: { id: true, legacyId: true, tiers: true, montant: true, paymentRefs: true } }),
    db.transferBatch.findMany({ select: { id: true, ref: true, status: true, lines: true } }),
    db.bankStatementLine.findMany({ where: { sens: "DEBIT" }, select: { date: true, extra: true } }),
  ]);
  const lines = creditLines(lots);
  const dateByLot = new Map<string, string>();
  for (const line of statement) {
    const lotId = extraOf(line.extra).rapprocheEnvoi;
    const date = toIsoDate(line.date);
    if (typeof lotId !== "string" || !date) continue;
    const known = dateByLot.get(lotId);
    if (!known || date < known) dateByLot.set(lotId, date);
  }
  const taken = new Set<string>();
  const plans: Plan[] = [];
  for (const request of requests) {
    if (linkedInvoices(request, byLegacy, debitByNumber).length > 0) continue;
    const montant = decimalToNumber(request.montant);
    if (montant <= 0 || !request.beneficiaire.trim()) continue;
    const same = debits.find((debit) => !taken.has(debit.id) && jsonList(debit.paymentRefs).length === 0 && Math.abs(decimalToNumber(debit.montant) - montant) < 0.01 && sameBeneficiaryStrict(debit.tiers, request.beneficiaire));
    if (same) taken.add(same.id);
    const found = lotsForPayment(request.beneficiaire, montant, lines);
    const dates = found.map((lot) => dateByLot.get(lot.lotId)).filter((date): date is string => Boolean(date)).sort();
    plans.push({
      id: request.id,
      ref: request.ref,
      beneficiaire: request.beneficiaire,
      montant,
      action: same ? "relier" : "creer",
      lots: lotLabel(found),
      dateVirement: dates.length ? (dates[dates.length - 1] ?? null) : null,
      request,
      existingId: same?.id ?? null,
      lotsFound: found,
    });
  }
  return plans;
}

/** Demandes de paiement qui n'ont pas encore de débit dans « Factures fournisseurs » (administrateur). */
export async function listMissingDebits(actor: AuthUser): Promise<ActionResult<MissingDebit[]>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  try {
    const plans = await buildPlans();
    return ok(plans.map(({ request: _request, existingId: _existingId, lotsFound: _lotsFound, ...item }) => item));
  } catch (error) {
    console.error("[dp] débits manquants :", error);
    return fail("Les demandes sans débit n'ont pas pu être listées.", "DATABASE");
  }
}

/**
 * Crée le débit fournisseur de chaque demande de paiement qui n'en a pas (ou relie le débit identique déjà saisi).
 * Un débit est réglé quand le virement est retrouvé dans un lot validé, ou quand la demande est archivée (ancien dossier) ;
 * sinon il reste en attente. Le lot et la date du virement sont gardés sur la facture (champ `virement`).
 */
export async function createMissingDebits(actor: AuthUser): Promise<ActionResult<{ created: number; linked: number; failed: number }>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  return runCreate(actor);
}

/** Même chose sans exiger le droit d'administrateur : appelée après l'import d'un classeur de demandes (le droit « Demandes » a déjà été vérifié). */
export async function createMissingDebitsAfterImport(actor: AuthUser): Promise<void> {
  const result = await runCreate(actor);
  if (!result.success) console.error("[dp] débits après import :", result.error);
}

async function runCreate(actor: AuthUser): Promise<ActionResult<{ created: number; linked: number; failed: number }>> {
  try {
    const plans = await buildPlans();
    const base = Date.now();
    let created = 0;
    let linked = 0;
    let failed = 0;
    for (const [index, plan] of plans.entries()) {
      try {
        const { request } = plan;
        const virement = { lots: plan.lots, date: plan.dateVirement };
        if (plan.existingId) {
          const row = await db.invoice.findUnique({ where: { id: plan.existingId } });
          if (!row) continue;
          const extra = { ...extraOf(row.extra), ...(plan.lots ? { virement } : {}) } as Prisma.InputJsonObject;
          await db.invoice.update({ where: { id: row.id }, data: { paymentRefs: [...new Set([...jsonList(row.paymentRefs), request.ref])], extra } });
          await db.paymentRequest.update({ where: { id: request.id }, data: { invoiceIds: [row.legacyId] } });
          linked += 1;
          continue;
        }
        const factures = Array.isArray(extraOf(request.extra).factures) ? (extraOf(request.extra).factures as Array<{ n?: unknown; d?: unknown }>) : [];
        const first = factures[0];
        const factureDate = typeof first?.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(first.d) ? first.d : toIsoDate(request.date);
        const paid = plan.lotsFound.length > 0 || request.archived;
        const dateReglement = plan.dateVirement ?? toIsoDate(request.date);
        const legacyId = `n-${crypto.randomUUID()}`;
        await db.invoice.create({
          data: {
            legacyId,
            sens: "DEBIT",
            status: paid ? "REGLE" : "EN_ATTENTE",
            // Une demande de remboursement client est classée « Remboursement Client », pas parmi les fournisseurs.
            categorie: readRefund(request.extra) ? "Remboursement Client" : (CATEGORY[request.produit] ?? "Fournisseur"),
            tiers: request.beneficiaire,
            numero: typeof first?.n === "string" ? first.n : "",
            libelle: jsonList(request.pieces).join(" ; ") || request.nature,
            montant: decimalToNumber(request.montant),
            dateOperation: paid && dateReglement ? fromIsoDate(dateReglement) : null,
            dateFacture: factureDate ? fromIsoDate(factureDate) : null,
            annee: Number((factureDate || dateReglement || String(new Date().getFullYear())).slice(0, 4)),
            mode: request.mode === "CHEQUE" ? "CHEQUE" : "VIREMENT",
            nature: "Charge",
            classe: 6,
            paymentRefs: [request.ref],
            origine: "demande de paiement",
            ordre: base + index,
            payroll: false,
            archived: false,
            extra: { ...(plan.lots ? { virement } : {}), ...(paid && plan.lotsFound.length === 0 ? { virementIntrouvable: true } : {}) } as Prisma.InputJsonObject,
            createdById: actor.id,
            updatedById: actor.id,
          },
        });
        await db.paymentRequest.update({ where: { id: request.id }, data: { invoiceIds: [legacyId] } });
        created += 1;
      } catch (error) {
        failed += 1;
        console.error("[dp] débit non créé pour", plan.ref, error);
      }
    }
    await logAction(actor, "Débits fournisseurs créés depuis les demandes de paiement", `${created} créé(s), ${linked} relié(s), ${failed} en échec – total ${formatDA(plans.reduce((sum, plan) => sum + plan.montant, 0))}`, true);
    return ok({ created, linked, failed });
  } catch (error) {
    console.error("[dp] création des débits :", error);
    return fail("Les débits n'ont pas pu être créés.", "DATABASE");
  }
}
