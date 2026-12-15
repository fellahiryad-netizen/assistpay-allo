"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { cancelChequeRemise, createChequeRemise, createVirementRemise } from "@/features/cheques/services/cheque-remise-service";
import type { ActionResult } from "@/types";

const createSchema = z.object({
  numero: z.string().trim().min(5, "Saisissez le numéro du chèque.").max(40),
  banque: z.string().trim().max(60),
  montant: z.number().positive("Saisissez le montant global du chèque."),
  dateRemise: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date de remise invalide."),
  invoiceIds: z.array(z.string().min(1)).min(1, "Cochez au moins une facture.").max(60),
});

const virementSchema = z.object({
  payeur: z.string().trim().min(2, "Indiquez le payeur (GAM, TRUST…).").max(60),
  reference: z.string().trim().max(60).default(""),
  montant: z.number().positive("Saisissez le montant global du virement."),
  dateRemise: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide."),
  lignes: z.array(z.object({ invoiceIds: z.array(z.string().min(1)).min(1).max(60) })).min(1, "Cochez au moins une facture.").max(30),
});

function refresh(): void {
  revalidatePath("/creances");
  revalidatePath("/factures");
  revalidatePath("/releve");
}

/** Met un chèque en remise : les factures cochées restent en attente jusqu'au rapprochement du relevé. */
export async function createChequeRemiseAction(input: z.input<typeof createSchema>): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(createSchema, input, createChequeRemise);
  if (result.success) refresh();
  return result;
}

/** Retire un chèque de la remise (rejeté ou saisi par erreur). */
export async function cancelChequeRemiseAction(id: string): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(z.string().min(1), id, (actor, value) => cancelChequeRemise(actor, value));
  if (result.success) refresh();
  return result;
}

/** Enregistre un virement global à recevoir : les factures cochées sont rapprochées du relevé dès que le montant apparaît. */
export async function createVirementRemiseAction(input: z.input<typeof virementSchema>): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(virementSchema, input, createVirementRemise);
  if (result.success) refresh();
  return result;
}
