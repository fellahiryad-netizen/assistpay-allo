"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { firstIssue, runAction, runUploadAction } from "@/app/actions/action-helpers";
import {
  correctBatchLineSchema,
  decideBatchSchema,
  decideLineChangeSchema,
  deleteBatchesSchema,
  matchingSchema,
  proposeLineChangeSchema,
  ribActionSchema,
  ribSaveSchema,
  sheetSchema,
  uploadCheckSchema,
  type CorrectBatchLineInput,
  type DecideBatchInput,
  type DecideLineChangeInput,
  type DeleteBatchesInput,
  type MatchingInput,
  type ProposeLineChangeInput,
  type RibActionInput,
  type RibSaveInput,
  type SheetInput,
} from "@/features/transfers/schemas";
import { ribAction, saveRib } from "@/features/transfers/services/rib-service";
import { rejectMatching, validateExactMatchings, validateMatching } from "@/features/transfers/services/transfer-matching";
import { checkUploadedFile, computeSheet, correctBatchLine, decideBatch, decideLineChange, deleteRejectedBatches, generateSheet, proposeLineChange } from "@/features/transfers/services/transfer-service";
import type { SheetLine } from "@/features/transfers/types";
import { fail, type ActionResult } from "@/types";

function refresh(): void {
  revalidatePath("/virements", "layout");
  revalidatePath("/demandes");
  revalidatePath("/releve", "layout");
}

/** Contrôle d'un fichier de virements déposé. */
export async function checkTransferFileAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const result = await runUploadAction(formData, async (actor, file) => {
    const options = uploadCheckSchema.safeParse({ type: formData.get("type"), mois: formData.get("mois"), annee: formData.get("annee") });
    if (!options.success) return fail<{ id: string }>(firstIssue(options.error), "VALIDATION");
    return checkUploadedFile(actor, file, options.data);
  });
  if (result.success) refresh();
  return result;
}

/** Validation / rejet / mise en attente d'un envoi. */
export async function decideBatchAction(input: DecideBatchInput): Promise<ActionResult<{ added: number; changes: number }>> {
  const result = await runAction(decideBatchSchema, input, decideBatch);
  if (result.success) refresh();
  return result;
}

/** Correction du RIB d'une ligne d'un envoi, avec son motif. */
export async function correctBatchLineAction(input: CorrectBatchLineInput): Promise<ActionResult<{ verdict: string }>> {
  const result = await runAction(correctBatchLineSchema, input, correctBatchLine);
  if (result.success) refresh();
  return result;
}

/** Calcul des lignes de l'état des virements. */
export async function computeSheetAction(input: SheetInput): Promise<ActionResult<{ lines: SheetLine[]; total: number; transfers: number; problems: number }>> {
  return runAction(sheetSchema, input, computeSheet);
}

/** Génération de l'état des virements. */
export async function generateSheetAction(input: SheetInput): Promise<ActionResult<{ batchId: string; name: string; batches: Array<{ id: string; name: string }> }>> {
  const result = await runAction(sheetSchema, input, generateSheet);
  if (result.success) refresh();
  return result;
}

/** Action sur un compte du référentiel RIB. */
export async function ribActionAction(input: RibActionInput): Promise<ActionResult<string>> {
  const result = await runAction(ribActionSchema, input, ribAction);
  if (result.success) refresh();
  return result;
}

/** Ajout / modification d'un compte du référentiel. */
export async function saveRibAction(input: RibSaveInput): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(ribSaveSchema, input, saveRib);
  if (result.success) refresh();
  return result;
}

/** Valide un rapprochement envoi ↔ relevé (le titre de la ligne prend celui de l'envoi). */
export async function validateMatchingAction(input: MatchingInput): Promise<ActionResult<true>> {
  const result = await runAction(matchingSchema, input, validateMatching);
  if (result.success) refresh();
  return result;
}

/** « Ce n'est pas ce virement » : la ligne n'est plus proposée pour cet envoi. */
export async function rejectMatchingAction(input: MatchingInput): Promise<ActionResult<true>> {
  const result = await runAction(matchingSchema, input, rejectMatching);
  if (result.success) refresh();
  return result;
}

/** Valide tous les rapprochements sans ambiguïté. */
export async function validateExactMatchingsAction(): Promise<ActionResult<{ validated: number; skipped: number }>> {
  const result = await runAction(z.object({}), {}, (actor) => validateExactMatchings(actor));
  if (result.success) refresh();
  return result;
}

/** Supprime des envois rejetés (après confirmation dans l'écran). */
export async function deleteRejectedBatchesAction(input: DeleteBatchesInput): Promise<ActionResult<{ deleted: number }>> {
  const result = await runAction(deleteBatchesSchema, input, deleteRejectedBatches);
  if (result.success) refresh();
  return result;
}

/** Demande d'ajout ou de retrait d'une ligne dans un envoi déjà établi (en attente de l'administrateur, sauf pour un administrateur). */
export async function proposeLineChangeAction(input: ProposeLineChangeInput): Promise<ActionResult<{ applied: boolean; released: number }>> {
  const result = await runAction(proposeLineChangeSchema, input, proposeLineChange);
  if (result.success) refresh();
  return result;
}

/** Décision d'un administrateur sur une demande de modification d'un envoi. */
export async function decideLineChangeAction(input: DecideLineChangeInput): Promise<ActionResult<{ applied: boolean; released: number }>> {
  const result = await runAction(decideLineChangeSchema, input, decideLineChange);
  if (result.success) refresh();
  return result;
}
