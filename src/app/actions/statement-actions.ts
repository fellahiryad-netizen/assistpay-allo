"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { applySettlementCorrections } from "@/features/statement/services/settlement-correction";
import { firstIssue, runAction, runUploadAction } from "@/app/actions/action-helpers";
import {
  applyProposalsSchema,
  rejectProposalsSchema,
  assignCaatSchema,
  assignCaatMonthsSchema,
  assignLineSchema,
  assignLinesSchema,
  invoiceSearchSchema,
  assignSearchSchema,
  columnMappingSchema,
  createFromLineSchema,
  doubleEntrySchema,
  ignoreLineSchema,
  lineIdSchema,
  linkExistingSchema,
  notDoubleSchema,
  transferLinkSchema,
  type ApplyProposalsInput,
  type RejectProposalsInput,
  type AssignCaatInput,
  type AssignCaatMonthsInput,
  type AssignLineInput,
  type AssignLinesInput,
  type InvoiceSearchInput,
  type AssignSearchInput,
  type CreateFromLineInput,
  type DoubleEntryInput,
  type IgnoreLineInput,
  type LinkExistingInput,
  type NotDoubleInput,
  type TransferLinkInput,
} from "@/features/statement/schemas";
import {
  applyDoubleEntry,
  autoReconcile,
  type AutoReconcileResult,
  applyTransferReconciliation,
  linkExistingDebit,
  markNotDouble,
  refuseTransfer,
} from "@/features/statement/services/double-entry-service";
import {
  analyseStatement,
  applyProposals,
  type ApplyProposalsResult,
  rejectProposals,
  assignCandidates,
  assignLine,
  assignLinesToInvoice,
  searchInvoicesForLines,
  assignToCaatAdvance,
  assignToCaatMonths,
  createInvoiceFromLine,
  detachLine,
  ignoreLine,
  previewStatement,
  recheckTodo,
  reopenLine,
} from "@/features/statement/services/statement-service";
import type { DetachResult, InvoiceForLines } from "@/features/statement/services/statement-service";
import type { AssignCandidate, StatementAnalysis, StatementPreview } from "@/features/statement/types";
import { fail, type ActionResult } from "@/types";

function refresh(): void {
  revalidatePath("/releve", "layout");
  revalidatePath("/factures");
  revalidatePath("/");
}

/** Lecture du fichier de la banque : colonnes proposées et aperçu. */
export async function previewStatementAction(formData: FormData): Promise<ActionResult<StatementPreview>> {
  return runUploadAction(formData, previewStatement);
}

/** Analyse du relevé avec la correspondance de colonnes choisie. */
export async function analyseStatementAction(formData: FormData): Promise<ActionResult<StatementAnalysis>> {
  const result = await runUploadAction(formData, async (actor, file) => {
    let raw: unknown;
    try {
      raw = JSON.parse(String(formData.get("mapping") ?? "{}"));
    } catch {
      return fail<StatementAnalysis>("Correspondance des colonnes invalide.", "VALIDATION");
    }
    const mapping = columnMappingSchema.safeParse(raw);
    if (!mapping.success) return fail<StatementAnalysis>(firstIssue(mapping.error), "VALIDATION");
    return analyseStatement(actor, file, mapping.data);
  });
  if (result.success) refresh();
  return result;
}

/** Validation des rapprochements cochés. */
export async function applyProposalsAction(input: ApplyProposalsInput): Promise<ActionResult<ApplyProposalsResult>> {
  const result = await runAction(applyProposalsSchema, input, applyProposals);
  if (result.success) refresh();
  return result;
}

/** Suggestions écartées : les lignes passent « à traiter » pour être corrigées à la main. */
export async function rejectProposalsAction(input: RejectProposalsInput): Promise<ActionResult<{ lines: number }>> {
  const result = await runAction(rejectProposalsSchema, input, rejectProposals);
  if (result.success) refresh();
  return result;
}

/** Nouvelle analyse des lignes « à traiter ». */
export async function recheckTodoAction(): Promise<ActionResult<StatementAnalysis>> {
  const result = await runAction(z.object({}), {}, (actor) => recheckTodo(actor));
  if (result.success) refresh();
  return result;
}

/** Ligne ignorée. */
export async function ignoreLineAction(input: IgnoreLineInput): Promise<ActionResult<true>> {
  const result = await runAction(ignoreLineSchema, input, ignoreLine);
  if (result.success) refresh();
  return result;
}

/** Ligne remise à traiter. */
export async function reopenLineAction(lineId: string): Promise<ActionResult<true>> {
  const result = await runAction(lineIdSchema, lineId, reopenLine);
  if (result.success) refresh();
  return result;
}

/** Détache une ligne du relevé : règlements annulés, ligne remise à traiter. */
export async function detachLineAction(lineId: string): Promise<ActionResult<DetachResult>> {
  const result = await runAction(lineIdSchema, lineId, detachLine);
  if (result.success) refresh();
  return result;
}

/** Rapproche plusieurs virements reçus d'une même facture (paiements partiels). */
export async function assignLinesAction(input: AssignLinesInput): Promise<ActionResult<{ lines: number; remaining: number }>> {
  const result = await runAction(assignLinesSchema, input, assignLinesToInvoice);
  if (result.success) refresh();
  return result;
}

/** Factures en attente proposées pour le rapprochement de plusieurs virements. */
export async function searchInvoicesForLinesAction(input: InvoiceSearchInput): Promise<ActionResult<InvoiceForLines[]>> {
  return runAction(invoiceSearchSchema, input, searchInvoicesForLines);
}

/** Factures proposées pour une affectation manuelle. */
export async function assignCandidatesAction(input: AssignSearchInput): Promise<ActionResult<AssignCandidate[]>> {
  return runAction(assignSearchSchema, input, assignCandidates);
}

/** Affectation manuelle d'une ligne. */
export async function assignLineAction(input: AssignLineInput): Promise<ActionResult<{ invoices: number }>> {
  const result = await runAction(assignLineSchema, input, assignLine);
  if (result.success) refresh();
  return result;
}

/** Affectation d'un règlement CAAT à une succursale et à un mois. */
export async function assignCaatAction(input: AssignCaatInput): Promise<ActionResult<{ invoices: number }>> {
  const result = await runAction(assignCaatSchema, input, assignToCaatAdvance);
  if (result.success) refresh();
  return result;
}

/** Affectation d'un virement global CAAT à plusieurs mois d'une succursale. */
export async function assignCaatMonthsAction(input: AssignCaatMonthsInput): Promise<ActionResult<{ invoices: number }>> {
  const result = await runAction(assignCaatMonthsSchema, input, assignToCaatMonths);
  if (result.success) refresh();
  return result;
}

/** Paiement ajouté au suivi depuis le relevé. */
export async function createInvoiceFromLineAction(input: CreateFromLineInput): Promise<ActionResult<{ invoiceId: string }>> {
  const result = await runAction(createFromLineSchema, input, createInvoiceFromLine);
  if (result.success) refresh();
  return result;
}

/** Rapprochement d'un débit global avec le détail de l'envoi de virements. */
export async function applyTransferAction(input: TransferLinkInput): Promise<ActionResult<{ found: number; created: number }>> {
  const result = await runAction(transferLinkSchema, input, applyTransferReconciliation);
  if (result.success) refresh();
  return result;
}

/** « C'est un autre virement ». */
export async function refuseTransferAction(input: TransferLinkInput): Promise<ActionResult<true>> {
  const result = await runAction(transferLinkSchema, input, refuseTransfer);
  if (result.success) refresh();
  return result;
}

/** Rapprochement avec une ligne déjà saisie au Débit. */
export async function linkExistingAction(input: LinkExistingInput): Promise<ActionResult<true>> {
  const result = await runAction(linkExistingSchema, input, linkExistingDebit);
  if (result.success) refresh();
  return result;
}

/** Validation d'un double emploi. */
export async function applyDoubleEntryAction(input: DoubleEntryInput): Promise<ActionResult<{ remaining: number }>> {
  const result = await runAction(doubleEntrySchema, input, applyDoubleEntry);
  if (result.success) refresh();
  return result;
}

/** Rapprochement automatique de tout ce qui est sûr (relevé ↔ envois, globaux ↔ lignes par prestataire). */
export async function autoReconcileAction(): Promise<ActionResult<AutoReconcileResult>> {
  const result = await runAction(z.object({}), {}, autoReconcile);
  if (result.success) refresh();
  return result;
}

/** « Ce n'est pas un doublon ». */
export async function markNotDoubleAction(input: NotDoubleInput): Promise<ActionResult<true>> {
  const result = await runAction(notDoubleSchema, input, markNotDouble);
  if (result.success) refresh();
  return result;
}

/** Affecte les paiements déjà effectués aux factures en attente de chaque prestataire (onglet Trésorerie). */
export async function applySettlementCorrectionsAction(input: { ids: string[] }): Promise<ActionResult<{ corrected: number }>> {
  const result = await runAction(z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(300) }), input, applySettlementCorrections);
  if (result.success) {
    refresh();
    revalidatePath("/tresorerie");
    revalidatePath("/factures");
  }
  return result;
}
