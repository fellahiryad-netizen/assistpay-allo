"use server";

import { revalidatePath } from "next/cache";
import { uploadPartnerFile } from "@/features/bdg/services/partner-history";
import { getCurrentUser } from "@/lib/auth";
import { fail, type ActionResult } from "@/types";

/** Conserve le fichier Excel d'une succursale CAAT (un fichier par envoi). Champs : mois (AAAA-MM), succursale, file. */
export async function storePartnerFileAction(formData: FormData): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const actor = await getCurrentUser();
    if (!actor) return fail("Votre session a expiré, reconnectez-vous.", "UNAUTHENTICATED");
    const entry = formData.get("file");
    if (!(entry instanceof File) || entry.size === 0) return fail("Aucun fichier reçu.", "VALIDATION");
    if (!/\.(xlsx|xlsm|xls)$/i.test(entry.name)) return fail(`« ${entry.name} » n'est pas un fichier Excel.`, "VALIDATION");
    const result = await uploadPartnerFile(actor, {
      mois: String(formData.get("mois") ?? ""),
      succursale: String(formData.get("succursale") ?? ""),
      name: entry.name.slice(0, 160),
      data: new Uint8Array(await entry.arrayBuffer()),
    });
    if (result.success) revalidatePath("/bdg");
    return result;
  } catch (error) {
    console.error("[action] fichier partenaire :", error);
    return fail("Le fichier n'a pas pu être conservé.");
  }
}
