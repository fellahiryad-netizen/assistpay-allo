"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { firstIssue, runAction, runUploadAction } from "@/app/actions/action-helpers";
import { caarAgenceSchema, caarArchiveSchema, caarBaremeSchema, caarSaveSchema, type CaarAgenceInput, type CaarArchiveInput, type CaarBaremeInput } from "@/features/caar/schemas";
import type { CaarBareme } from "@/features/caar/services/caar-engine";
import type { CaarReseauRow } from "@/features/caar/lib/reseau-merge";
import type { ReseauAjout } from "@/features/caar/data/reseau";
import { addAgence, archiveAgenceCaar, saveAgenceCaar } from "@/features/caar/services/caar-reseau";
import { addAgenceToProduction, previewProduction, saveBareme, saveProduction, type CaarPreview } from "@/features/caar/services/caar-service";
import { fail, type ActionResult } from "@/types";

/** Aperçu du contrôle d'un fichier de production CAAR (rien n'est enregistré). */
export async function previewCaarAction(formData: FormData): Promise<ActionResult<CaarPreview>> {
  return runUploadAction(formData, previewProduction);
}

/** Contrôle et enregistrement d'un fichier de production CAAR. */
export async function saveCaarAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const result = await runUploadAction(formData, async (actor, file) => {
    const options = caarSaveSchema.safeParse({ annee: formData.get("annee"), mois: formData.get("mois"), succursale: formData.get("succursale") });
    if (!options.success) return fail<{ id: string }>(firstIssue(options.error), "VALIDATION");
    return saveProduction(actor, file, options.data);
  });
  if (result.success) revalidatePath("/caar", "layout");
  return result;
}

/** Enregistre (ou rétablit) le barème et les taux CAAR : administrateur uniquement. */
export async function saveCaarBaremeAction(input: CaarBaremeInput): Promise<ActionResult<CaarBareme>> {
  const result = await runAction(caarBaremeSchema, input, async (actor, data) => {
    if (data.reset) return saveBareme(actor, null);
    const hundredth = (value: number): number => Math.round(value * 100) / 10000;
    return saveBareme(actor, {
      prices: data.prices,
      coefs: data.coefs.map(hundredth),
      avFee: data.avFee,
      options: data.options,
      rates: { allo: hundredth(data.rates.allo), av: hundredth(data.rates.av), tva: hundredth(data.rates.tva) },
    });
  });
  if (result.success) revalidatePath("/caar", "layout");
  return result;
}

/** Ajoute au réseau CAAR une agence rencontrée dans un fichier mais absente du réseau (traçabilité : auteur, date, fichier). */
export async function addCaarAgenceAction(input: CaarAgenceInput): Promise<ActionResult<ReseauAjout>> {
  const result = await runAction(caarAgenceSchema, input, (actor, data) => addAgence(actor, data));
  if (result.success) revalidatePath("/caar", "layout");
  return result;
}

/** Ajoute ou modifie une agence du réseau CAAR (onglet « Réseau CAAR »). */
export async function saveCaarAgenceAction(input: CaarAgenceInput): Promise<ActionResult<CaarReseauRow>> {
  const result = await runAction(caarAgenceSchema, input, (actor, data) => saveAgenceCaar(actor, data));
  if (result.success) {
    revalidatePath("/caar", "layout");
    revalidatePath("/caar-regul");
  }
  return result;
}

/** Retire une agence du réseau CAAR ou la réactive. */
export async function archiveCaarAgenceAction(input: CaarArchiveInput): Promise<ActionResult<CaarReseauRow>> {
  const result = await runAction(caarArchiveSchema, input, (actor, data) => archiveAgenceCaar(actor, data));
  if (result.success) {
    revalidatePath("/caar", "layout");
    revalidatePath("/caar-regul");
  }
  return result;
}

const productionAgenceSchema = z.object({
  productionId: z.string().min(1),
  code: z.string().trim().min(1, "Code agence requis.").max(12).regex(/^[0-9A-Za-z-]+$/, "Code agence invalide."),
  succ: z.enum(["CHERAGA", "BOUZAREAH", "ANNABA", "CONSTANTINE", "ORAN"], { errorMap: () => ({ message: "Choisissez la succursale." }) }),
  type: z.enum(["AGD", "AGA"]),
  directeur: z.string().trim().max(120).default(""),
});

/** Ajoute au réseau CAAR une agence absente d'une production contrôlée et met cette production à jour. */
export async function addAgenceToProductionAction(input: z.input<typeof productionAgenceSchema>): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(productionAgenceSchema, input, (actor, data) => addAgenceToProduction(actor, data));
  if (result.success) revalidatePath("/caar", "layout");
  return result;
}
