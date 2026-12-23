"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, runUploadAction } from "@/app/actions/action-helpers";
import { avoirRetenueStatusSchema, dpCreateSchema, dpIdSchema, dpLinkSchema, dpPrintListSchema, dpUpdateSchema, providerFiscalSchema, type AvoirRetenueStatusInput, type ProviderFiscalInput, type DpCreateInput, type DpPrintListInput, type DpLinkInput, type DpUpdateInput } from "@/features/payment-requests/schemas";
import {
  applyRequestImport,
  createFromInvoices,
  deleteRequest,
  invoiceOptions,
  linkInvoices,
  listPrintableRequests,
  previewRequestImport,
  updateRequest,
} from "@/features/payment-requests/services/payment-request-service";
import type { AvoirRetenueInfo } from "@/features/payment-requests/lib/avoir-retenue";
import { saveProviderFiscal, setAvoirRetenueStatus } from "@/features/payment-requests/services/avoir-retenue-service";
import { createMissingDebitsAfterImport } from "@/features/payment-requests/services/dp-debit-service";
import { applySupplierImport, previewSupplierImport, type SupplierPlan } from "@/features/payment-requests/services/supplier-import";
import type { DpImportPlan, DpInvoiceOption, DpPrintableDTO, PaymentRequestDTO } from "@/features/payment-requests/types";
import { ok, type ActionResult } from "@/types";

function refresh(id?: string): void {
  revalidatePath("/demandes");
  revalidatePath("/demandes/remboursements");
  if (id) revalidatePath(`/demandes/${id}`);
  revalidatePath("/factures");
}

/** Enregistrement / validation d'une demande. */
export async function updateRequestAction(input: DpUpdateInput): Promise<ActionResult<PaymentRequestDTO>> {
  const result = await runAction(dpUpdateSchema, input, updateRequest);
  if (result.success) refresh(input.id);
  return result;
}

/** Création d'une demande depuis des factures fournisseurs. */
export async function createRequestAction(input: DpCreateInput): Promise<ActionResult<{ id: string; ref: string }>> {
  const result = await runAction(dpCreateSchema, input, createFromInvoices);
  if (result.success) refresh(result.data.id);
  return result;
}

/** Liaison d'une demande à des factures. */
export async function linkRequestAction(input: DpLinkInput): Promise<ActionResult<true>> {
  const result = await runAction(dpLinkSchema, input, linkInvoices);
  if (result.success) refresh(input.id);
  return result;
}

/** Suppression d'une demande (administrateurs). */
export async function deleteRequestAction(id: string): Promise<ActionResult<true>> {
  const result = await runAction(dpIdSchema, id, deleteRequest);
  if (result.success) refresh();
  return result;
}

/** Recherche de factures fournisseurs en attente. */
export async function requestInvoiceOptionsAction(search: string): Promise<ActionResult<DpInvoiceOption[]>> {
  return runAction(z.string().trim().max(120), search, invoiceOptions);
}

/** Aperçu de l'import d'un classeur de demandes. */
export async function previewRequestImportAction(formData: FormData): Promise<ActionResult<DpImportPlan>> {
  return runUploadAction(formData, previewRequestImport);
}

/** Application de l'import d'un classeur de demandes. */
export async function applyRequestImportAction(formData: FormData): Promise<ActionResult<{ created: string[]; updated: number }>> {
  // Les demandes importées laissent aussitôt leur débit dans « Factures fournisseurs ».
  const result = await runUploadAction(formData, async (actor, file) => {
    const done = await applyRequestImport(actor, file);
    if (done.success) await createMissingDebitsAfterImport(actor);
    return done;
  });
  if (result.success) {
    refresh();
    revalidatePath("/factures");
  }
  return result;
}

/** Aperçu de l'import du canevas des factures fournisseurs. */
export async function previewSupplierImportAction(formData: FormData): Promise<ActionResult<SupplierPlan>> {
  return runUploadAction(formData, previewSupplierImport);
}

/** Création des factures fournisseurs du canevas et de leurs demandes de paiement. */
export async function applySupplierImportAction(formData: FormData): Promise<ActionResult<{ invoices: number; requests: string[] }>> {
  const result = await runUploadAction(formData, applySupplierImport);
  if (result.success) {
    refresh();
    revalidatePath("/");
  }
  return result;
}

const bulkIdsSchema = z.object({ ids: z.array(dpIdSchema).min(1).max(200) });

/** Suppression de plusieurs demandes (administrateurs) ; renvoie le nombre supprimé et les refus. */
export async function deleteRequestsBulkAction(input: { ids: string[] }): Promise<ActionResult<{ done: number; failures: string[] }>> {
  const result = await runAction(bulkIdsSchema, input, async (actor, value): Promise<ActionResult<{ done: number; failures: string[] }>> => {
    let done = 0;
    const failures: string[] = [];
    for (const id of value.ids) {
      const one = await deleteRequest(actor, id);
      if (one.success) done += 1;
      else failures.push(one.error);
    }
    return ok({ done, failures });
  });
  if (result.success) refresh();
  return result;
}

/** Demandes proposées à l'impression multiple. */
export async function printableRequestsAction(input: DpPrintListInput): Promise<ActionResult<DpPrintableDTO[]>> {
  return runAction(dpPrintListSchema, input, listPrintableRequests);
}

/** Enregistre les coordonnées fiscales du prestataire d'une demande avec retenue (nécessaires pour imprimer son avoir). */
export async function saveProviderFiscalAction(input: ProviderFiscalInput): Promise<ActionResult<AvoirRetenueInfo | null>> {
  const result = await runAction(providerFiscalSchema, input, saveProviderFiscal);
  if (result.success) {
    refresh(input.id);
    revalidatePath("/avoirs");
  }
  return result;
}

/** Change le suivi de l'avoir sur retenue (à envoyer, envoyé, signé reçu). */
export async function setAvoirRetenueStatusAction(input: AvoirRetenueStatusInput): Promise<ActionResult<true>> {
  const result = await runAction(avoirRetenueStatusSchema, input, setAvoirRetenueStatus);
  if (result.success) {
    refresh(input.id);
    revalidatePath("/avoirs");
  }
  return result;
}
