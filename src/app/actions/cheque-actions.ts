"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { getCurrentUser } from "@/lib/auth";
import type { BankTransferList } from "@/features/cheques/lib/bank-transfer-list";
import { readBankTransferPdf } from "@/features/cheques/services/bank-pdf-service";
import { cancelChequeRemise, createChequeRemise, createSupplierSettlement, createVirementRemise } from "@/features/cheques/services/cheque-remise-service";
import { fail, type ActionResult } from "@/types";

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

const settlementSchema = z.object({
  mode: z.enum(["cheque", "virement"]),
  numero: z.string().trim().min(1, "Saisissez le numéro du chèque ou la référence du virement.").max(40),
  banque: z.string().trim().max(60).default(""),
  montant: z.number().positive("Saisissez le montant global."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide."),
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

/** Règlement global à un fournisseur (un chèque ou un virement pour plusieurs factures) : détecté sur le relevé dès qu'il est débité. */
export async function createSupplierSettlementAction(input: z.input<typeof settlementSchema>): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(settlementSchema, input, createSupplierSettlement);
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

const MAX_PDF_BYTES = 4 * 1024 * 1024;

/** Lit le PDF « Liste des transactions » de la banque d'un payeur (virement groupé) pour préparer le rapprochement. */
export async function readVirementPdfAction(formData: FormData): Promise<ActionResult<BankTransferList>> {
  try {
    const actor = await getCurrentUser();
    if (!actor) return fail("Votre session a expiré, reconnectez-vous.", "UNAUTHENTICATED");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return fail("Choisissez un fichier PDF.", "VALIDATION");
    if (!/\.pdf$/i.test(file.name)) return fail("Format non pris en charge : choisissez le PDF de la banque.", "VALIDATION");
    if (file.size > MAX_PDF_BYTES) return fail("Fichier trop volumineux (4 Mo maximum).", "VALIDATION");
    return await readBankTransferPdf(actor, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    console.error("[virement] envoi du PDF :", error);
    return fail("Le fichier n'a pas pu être traité.");
  }
}
