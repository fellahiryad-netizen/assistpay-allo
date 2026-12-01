import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import { applyTransferReconciliation } from "@/features/statement/services/double-entry-service";
import { alignStatementTitles } from "@/features/statement/services/title-service";
import { lineRefusals } from "@/features/statement/services/statement-service";
import { proposeMatches, type MatchLine } from "@/features/transfers/lib/matching";
import { decideBatch } from "@/features/transfers/services/transfer-service";
import { batchProductLabel } from "@/features/transfers/lib/batch-product";
import { loadRefundRequests } from "@/features/transfers/services/batch-product";
import { productLabel } from "@/features/transfers/services/transfer-lines";
import { fail, ok, type ActionResult } from "@/types";
import { toIsoDate } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";

/** Rapprochement proposé entre un envoi en attente et un débit du relevé. */
export interface MatchingDTO {
  batchId: string;
  ref: string;
  produit: string;
  mois: string;
  annee: number | null;
  nb: number;
  montant: number;
  lineId: string;
  date: string;
  /** Libellé actuel de la ligne dans le CRM. */
  libelle: string;
  /** Libellé d'origine de la banque, si le titre a déjà été corrigé. */
  libelleBanque: string;
  /** Plusieurs possibilités : à vérifier à la main. */
  ambiguous: boolean;
  /** Le titre de la ligne a déjà été remplacé par celui de l'envoi. */
  titled: boolean;
}

function obj(value: Prisma.JsonValue | null | undefined): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Prisma.JsonObject) : {};
}

function claimedBy(extra: Prisma.JsonValue): string | null {
  const value = obj(extra).rapprocheEnvoi;
  return typeof value === "string" ? value : null;
}

/** Libellé d'origine de la banque, conservé quand le titre est corrigé. */
function bankLabel(extra: Prisma.JsonValue): string {
  const value = obj(extra).libelleBanque;
  return typeof value === "string" ? value : "";
}

/** Envois en attente et débits du relevé de même montant : propositions à valider, refuser ou examiner. */
export async function listMatchings(actor: AuthUser): Promise<ActionResult<{ items: MatchingDTO[]; canEdit: boolean }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  if (!can(actor, "RELEVE")) return ok({ items: [], canEdit: false });
  try {
    if (can(actor, "VIR", "EDIT") && can(actor, "RELEVE", "EDIT")) await alignStatementTitles(actor);
    const batches = await db.transferBatch.findMany({ where: { status: "attente" }, orderBy: [{ annee: "desc" }, { updatedAt: "desc" }] });
    const debits = batches.map((batch) => batch.debit).filter((debit) => decimalToNumber(debit) > 0);
    if (debits.length === 0) return ok({ items: [], canEdit: can(actor, "VIR", "EDIT") && can(actor, "RELEVE", "EDIT") });
    const rows = await db.bankStatementLine.findMany({ where: { sens: "DEBIT", montant: { in: debits } }, orderBy: { date: "desc" } });
    const lines: MatchLine[] = rows.map((row) => ({
      id: row.id,
      date: toIsoDate(row.date) ?? "",
      libelle: row.libelle,
      montant: decimalToNumber(row.montant),
      status: row.status,
      refused: lineRefusals(row.extra),
      claimedBy: claimedBy(row.extra),
    }));
    const refunds = await loadRefundRequests();
    const proposals = proposeMatches(batches.map((batch) => ({ id: batch.id, debit: decimalToNumber(batch.debit) })), lines);
    const items: MatchingDTO[] = proposals.flatMap((proposal) => {
      const batch = batches.find((entry) => entry.id === proposal.batchId);
      const row = rows.find((entry) => entry.id === proposal.line.id);
      if (!batch || !row) return [];
      const original = bankLabel(row.extra);
      return [
        {
          batchId: batch.id,
          ref: batch.ref || batch.fichier,
          produit: batchProductLabel(batch.type, batch.lines, refunds, productLabel(batch.type)),
          mois: batch.mois,
          annee: batch.annee,
          nb: batch.nb,
          montant: decimalToNumber(batch.debit),
          lineId: row.id,
          date: proposal.line.date,
          libelle: row.libelle,
          libelleBanque: original,
          ambiguous: proposal.ambiguous,
          titled: Boolean(original) && claimedBy(row.extra) === batch.id,
        },
      ];
    });
    return ok({ items, canEdit: can(actor, "VIR", "EDIT") && can(actor, "RELEVE", "EDIT") });
  } catch (error) {
    console.error("[virements] rapprochements :", error);
    return fail("Les rapprochements n'ont pas pu être calculés.", "DATABASE");
  }
}

/**
 * Valide un rapprochement : l'envoi passe à « validé » (mêmes contrôles qu'une validation habituelle),
 * et le titre de la ligne du relevé est remplacé par celui de l'envoi. Le libellé de la banque est conservé à part.
 */
export async function validateMatching(actor: AuthUser, input: { batchId: string; lineId: string }): Promise<ActionResult<true>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  const access = requireAccess(actor, "RELEVE", "EDIT");
  if (!access.success) return access;
  const [batch, line] = await Promise.all([db.transferBatch.findUnique({ where: { id: input.batchId } }), db.bankStatementLine.findUnique({ where: { id: input.lineId } })]);
  if (!batch || !line) return fail("Envoi ou ligne du relevé introuvable.", "NOT_FOUND");
  if (line.sens !== "DEBIT" || Math.abs(decimalToNumber(line.montant) - decimalToNumber(batch.debit)) >= 0.01) return fail("Le montant de l'envoi ne correspond pas à ce débit.", "VALIDATION");
  const owner = claimedBy(line.extra);
  if (owner && owner !== batch.id) return fail("Cette ligne du relevé est déjà rapprochée d'un autre envoi.", "CONFLICT");
  try {
    const decision = await decideBatch(actor, { id: batch.id, statut: "valide", comment: `Rapproché du relevé du ${formatDate(toIsoDate(line.date))}` });
    if (!decision.success) return decision;
    // Une fois l'envoi validé et rapproché, les paiements en attente de chaque prestataire sont soldés automatiquement.
    let settled = "";
    if (line.status === "A_TRAITER" && can(actor, "FFOUR", "EDIT")) {
      const applied = await applyTransferReconciliation(actor, { lineId: line.id, batchId: batch.id });
      settled = applied.success ? `${applied.data.found} facture(s) soldée(s) ou payée(s) en partie, ${applied.data.created} ligne(s) créée(s)` : "";
    }
    const title = batch.ref || batch.fichier;
    const base = obj(line.extra);
    await db.bankStatementLine.update({
      where: { id: line.id },
      data: {
        libelle: title,
        extra: { ...base, libelleBanque: bankLabel(line.extra) || line.libelle, rapprocheEnvoi: batch.id, rapprochePar: actor.name } as Prisma.InputJsonObject,
      },
    });
    await logAction(actor, "Rapprochement validé : envoi ↔ relevé", `${title} – ${formatDA(decimalToNumber(batch.debit))} – ligne du ${formatDate(toIsoDate(line.date))} (« ${line.libelle} »)${settled ? ` – ${settled}` : ""}`);
    return ok(true);
  } catch (error) {
    console.error("[virements] validation du rapprochement :", error);
    return fail("Le rapprochement n'a pas pu être validé.", "DATABASE");
  }
}

/** « Ce n'est pas ce virement » : la ligne n'est plus proposée pour cet envoi. */
export async function rejectMatching(actor: AuthUser, input: { batchId: string; lineId: string }): Promise<ActionResult<true>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  const access = requireAccess(actor, "RELEVE", "EDIT");
  if (!access.success) return access;
  const [batch, line] = await Promise.all([db.transferBatch.findUnique({ where: { id: input.batchId } }), db.bankStatementLine.findUnique({ where: { id: input.lineId } })]);
  if (!batch || !line) return fail("Envoi ou ligne du relevé introuvable.", "NOT_FOUND");
  const base = obj(line.extra);
  const refused = [...new Set([...lineRefusals(line.extra), batch.id])];
  await db.bankStatementLine.update({ where: { id: line.id }, data: { extra: { ...base, envoiNon: refused } as Prisma.InputJsonObject } });
  await logAction(actor, "Rapprochement refusé : envoi ↔ relevé", `${batch.ref || batch.fichier} – ligne du ${formatDate(toIsoDate(line.date))} – ${formatDA(decimalToNumber(line.montant))}`);
  return ok(true);
}

/** Valide d'un coup tous les rapprochements sans ambiguïté (un seul envoi pour une seule ligne). */
export async function validateExactMatchings(actor: AuthUser): Promise<ActionResult<{ validated: number; skipped: number }>> {
  const list = await listMatchings(actor);
  if (!list.success) return list;
  let validated = 0;
  let skipped = 0;
  for (const item of list.data.items) {
    if (item.ambiguous) {
      skipped += 1;
      continue;
    }
    const outcome = await validateMatching(actor, { batchId: item.batchId, lineId: item.lineId });
    if (outcome.success) validated += 1;
    else skipped += 1;
  }
  return ok({ validated, skipped });
}
