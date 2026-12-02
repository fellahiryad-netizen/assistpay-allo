"use server";

import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { listRegulFiles, saveRegulFile, type RegulFileInfo } from "@/features/regul-files/services/regul-file-store";
import { getCurrentUser } from "@/lib/auth";
import { fail, type ActionResult } from "@/types";

const produitSchema = z.enum(["CAAT", "CAAR"]);

/** Liste des fichiers de régularisation conservés pour un produit. */
export async function listRegulFilesAction(input: { produit: "CAAT" | "CAAR" }): Promise<ActionResult<RegulFileInfo[]>> {
  return runAction(z.object({ produit: produitSchema }), input, (actor, d) => listRegulFiles(actor, d.produit));
}

/** Conserve un fichier de production de la régularisation. Champs : produit, succursale, periode, file (un fichier par envoi). */
export async function storeRegulFileAction(formData: FormData): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const actor = await getCurrentUser();
    if (!actor) return fail("Votre session a expiré, reconnectez-vous.", "UNAUTHENTICATED");
    const produit = produitSchema.safeParse(formData.get("produit"));
    if (!produit.success) return fail("Produit invalide.", "VALIDATION");
    const entry = formData.get("file");
    if (!(entry instanceof File) || entry.size === 0) return fail("Aucun fichier reçu.", "VALIDATION");
    if (!/\.(xlsx|xlsm|xls|xltx|xltm|csv|txt)$/i.test(entry.name)) return fail(`« ${entry.name} » n'est pas un fichier Excel ou CSV.`, "VALIDATION");
    return await saveRegulFile(actor, {
      produit: produit.data,
      succursale: String(formData.get("succursale") ?? "").slice(0, 80),
      periode: String(formData.get("periode") ?? "").slice(0, 80),
      name: entry.name.slice(0, 160),
      data: new Uint8Array(await entry.arrayBuffer()),
    });
  } catch (error) {
    console.error("[action] fichier de régularisation :", error);
    return fail("Le fichier n'a pas pu être conservé.");
  }
}
