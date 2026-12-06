import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { CAAT_SUCCS, caatKey, type CaatSucc } from "@/features/caat/data/reseau";
import { mergeReseau, readEdits, type CaatAgenceRow, type CaatEdit as Edit } from "@/features/caat/lib/merge";
import type { CaatAgenceInput, CaatArchiveInput } from "@/features/caat/schemas";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

export type { CaatAgenceRow } from "@/features/caat/lib/merge";

/* Réseau CAAT : le fichier d'origine (RESEAU_CAAT) + les ajouts, modifications et archivages saisis à la main (réglage « caat:reseau:edits »).
   Chaque entrée garde qui l'a saisie et quand ; rien n'est supprimé, une agence se met en archive. */

const KEY = "caat:reseau:edits";

async function loadEdits(): Promise<Edit[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return readEdits(row?.value);
}

async function saveEdits(edits: Edit[]): Promise<void> {
  const value = JSON.parse(JSON.stringify(edits)) as never;
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Réseau CAAT complet (agences du fichier, ajoutées, modifiées ou archivées). */
export async function listReseauCaat(actor: AuthUser): Promise<ActionResult<CaatAgenceRow[]>> {
  const guard = requireAccess(actor, "FCLI");
  if (!guard.success) return guard;
  return ok(mergeReseau(await loadEdits()));
}

const describe = (a: { code: string; succ: string; type: string; nom: string; email: string }): string => `${a.code} – ${a.nom} (${a.type === "AGA" ? "agent agréé" : "agence directe"}, ${a.succ})${a.email ? ` – ${a.email}` : ""}`;

/** Ajoute une agence au réseau CAAT, ou modifie une agence existante (nom, type, e-mail, code, succursale) ; écrit au journal avec l'avant et l'après. */
export async function saveAgenceCaat(actor: AuthUser, input: CaatAgenceInput & { code: string; succ: CaatSucc; type: "AG" | "AGA"; nom: string }): Promise<ActionResult<CaatAgenceRow>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  try {
    const edits = await loadEdits();
    const all = mergeReseau(edits);
    const editing = Boolean(input.ancienCode);
    const before = editing ? all.find((row) => caatKey(row.succ, row.code) === caatKey(input.ancienneSucc ?? "", input.ancienCode ?? "")) : undefined;
    if (editing && !before) return fail("Agence à modifier introuvable.", "NOT_FOUND");
    const newKey = caatKey(input.succ, input.code);
    if (all.some((row) => caatKey(row.succ, row.code) === newKey) && (!before || caatKey(before.succ, before.code) !== newKey)) return fail("Ce code agence existe déjà dans cette succursale.", "CONFLICT");
    const edit: Edit = { code: input.code, succ: input.succ, type: input.type, nom: input.nom, email: input.email ?? "", archive: before?.archive ?? false, origine: before && before.origine !== "ajout" ? "modifiee" : "ajout", majPar: actor.name, majLe: new Date().toISOString() };
    let next = edits.filter((e) => caatKey(e.succ, e.code) !== newKey);
    // Changement de code ou de succursale : l'ancienne entrée est archivée (elle reste visible et tracée).
    if (before && caatKey(before.succ, before.code) !== newKey) {
      const old: Edit = { code: before.code, succ: before.succ, type: before.type, nom: before.nom, email: before.email, archive: true, origine: "modifiee", majPar: actor.name, majLe: edit.majLe };
      next = [...next.filter((e) => caatKey(e.succ, e.code) !== caatKey(before.succ, before.code)), old];
    }
    next.push(edit);
    await saveEdits(next);
    await logAction(actor, editing ? "Réseau CAAT : agence modifiée" : "Réseau CAAT : agence ajoutée", editing && before ? `${describe(before)} → ${describe(edit)}` : describe(edit));
    const row = mergeReseau(next).find((r) => caatKey(r.succ, r.code) === newKey);
    return row ? ok(row) : fail("L'agence n'a pas pu être enregistrée.", "DATABASE");
  } catch (error) {
    console.error("[caat] réseau :", error);
    return fail("L'agence n'a pas pu être enregistrée.", "DATABASE");
  }
}

/** Archive une agence du réseau CAAT (ou la réactive) ; elle n'est jamais supprimée. */
export async function archiveAgenceCaat(actor: AuthUser, input: CaatArchiveInput & { code: string; succ: CaatSucc; archive: boolean }): Promise<ActionResult<CaatAgenceRow>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  try {
    const edits = await loadEdits();
    const current = mergeReseau(edits).find((row) => caatKey(row.succ, row.code) === caatKey(input.succ, input.code));
    if (!current) return fail("Agence introuvable.", "NOT_FOUND");
    const edit: Edit = { code: current.code, succ: current.succ, type: current.type, nom: current.nom, email: current.email, archive: input.archive, origine: current.origine === "ajout" ? "ajout" : "modifiee", majPar: actor.name, majLe: new Date().toISOString() };
    const next = [...edits.filter((e) => caatKey(e.succ, e.code) !== caatKey(edit.succ, edit.code)), edit];
    await saveEdits(next);
    await logAction(actor, input.archive ? "Réseau CAAT : agence archivée" : "Réseau CAAT : agence réactivée", describe(edit));
    const row = mergeReseau(next).find((r) => caatKey(r.succ, r.code) === caatKey(edit.succ, edit.code));
    return row ? ok(row) : fail("Opération impossible.", "DATABASE");
  } catch (error) {
    console.error("[caat] archivage :", error);
    return fail("Opération impossible.", "DATABASE");
  }
}
