"use server";

import { runUploadAction } from "@/app/actions/action-helpers";
import { previewPassifAnnexe, type PassifPreview } from "@/features/billing/services/passif-annexe-service";
import type { ActionResult } from "@/types";

/** Lecture du détail Excel d'une refacturation de passifs : dossiers à refacturer et dossiers déjà refacturés (rien n'est enregistré). */
export async function previewPassifAnnexeAction(formData: FormData): Promise<ActionResult<PassifPreview>> {
  const client = String(formData.get("client") ?? "");
  const issued = String(formData.get("issuedId") ?? "");
  return runUploadAction(formData, (actor, file) => previewPassifAnnexe(actor, file.bytes, client, issued || undefined));
}
