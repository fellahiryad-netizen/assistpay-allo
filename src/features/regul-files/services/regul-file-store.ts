import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

/** Produit concerné par la régularisation. */
export type RegulProduit = "CAAT" | "CAAR";

/** Fichier conservé (sans son contenu). */
export interface RegulFileInfo {
  id: string;
  produit: RegulProduit;
  succursale: string;
  periode: string;
  name: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
}

/** Taille maximale d'un fichier conservé (limite des envois du serveur). */
export const REGUL_FILE_MAX = 3_500_000;

/**
 * Conserve un fichier de production utilisé pour une régularisation 10 %.
 * Un fichier identique (même produit, succursale, nom et contenu) déjà conservé n'est pas dupliqué.
 */
export async function saveRegulFile(actor: AuthUser, input: { produit: RegulProduit; succursale: string; periode: string; name: string; data: Uint8Array }): Promise<ActionResult<{ saved: boolean }>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  if (input.data.byteLength === 0) return fail(`« ${input.name} » est vide.`, "VALIDATION");
  if (input.data.byteLength > REGUL_FILE_MAX) return fail(`« ${input.name} » dépasse 3,5 Mo : il ne peut pas être conservé dans le CRM.`, "VALIDATION");
  try {
    // Même nom et même taille : on compare le contenu, pour ne pas ignorer une extraction régénérée après une modification.
    const candidates = await db.regulFile.findMany({ where: { produit: input.produit, succursale: input.succursale, name: input.name, size: input.data.byteLength }, select: { data: true } });
    if (candidates.some((row: { data: Uint8Array }) => Buffer.compare(Buffer.from(row.data), Buffer.from(input.data)) === 0)) return ok({ saved: false });
    await db.regulFile.create({ data: { produit: input.produit, succursale: input.succursale, periode: input.periode, name: input.name, size: input.data.byteLength, data: input.data, uploadedBy: actor.name } });
    await logAction(actor, "Fichier de régularisation conservé", `${input.produit} – ${input.succursale} – ${input.periode} – ${input.name} (${Math.round(input.data.byteLength / 1024)} Ko)`);
    return ok({ saved: true });
  } catch (error) {
    console.error("[regul] fichier non conservé :", error);
    return fail(`« ${input.name} » n'a pas pu être conservé.`, "DATABASE");
  }
}

/** Liste des fichiers conservés, plus récents d'abord. */
export async function listRegulFiles(actor: AuthUser, produit: RegulProduit): Promise<ActionResult<RegulFileInfo[]>> {
  const guard = requireAccess(actor, "FCLI");
  if (!guard.success) return guard;
  try {
    const rows = await db.regulFile.findMany({ where: { produit }, select: { id: true, produit: true, succursale: true, periode: true, name: true, size: true, uploadedBy: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 500 });
    return ok(rows.map((row: { id: string; produit: string; succursale: string; periode: string; name: string; size: number; uploadedBy: string; createdAt: Date }) => ({ id: row.id, produit: row.produit === "CAAR" ? "CAAR" : "CAAT", succursale: row.succursale, periode: row.periode, name: row.name, size: row.size, uploadedBy: row.uploadedBy, createdAt: row.createdAt.toISOString() })));
  } catch (error) {
    console.error("[regul] liste des fichiers impossible :", error);
    return fail("La liste des fichiers n'a pas pu être lue.", "DATABASE");
  }
}

/** Contenu d'un fichier conservé (téléchargement). */
export async function readRegulFile(actor: AuthUser, id: string): Promise<ActionResult<{ name: string; data: Uint8Array }>> {
  const guard = requireAccess(actor, "FCLI");
  if (!guard.success) return guard;
  try {
    const row = await db.regulFile.findUnique({ where: { id } });
    if (!row) return fail("Fichier introuvable.", "NOT_FOUND");
    return ok({ name: row.name, data: new Uint8Array(row.data) });
  } catch (error) {
    console.error("[regul] lecture du fichier impossible :", error);
    return fail("Le fichier n'a pas pu être lu.", "DATABASE");
  }
}
