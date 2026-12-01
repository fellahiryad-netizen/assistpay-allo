"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { cancelChequeRemise, createChequeRemise } from "@/features/cheques/services/cheque-remise-service";
import type { ActionResult } from "@/types";

const createSchema = z.object({
  numero: z.string().trim().min(5, "Saisissez le numéro du chèque.").max(40),
  banque: z.string().trim().max(60),
  montant: z.number().positive("Saisissez le montant global du chèque."),
  dateRemise: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date de remise invalide."),
  invoiceIds: z.array(z.string().min(1)).min(1, "Cochez au moins une facture.").max(60),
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
