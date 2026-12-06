import { mergeCaarReseau, reseauForControl, type CaarEdit, type CaarReseauRow } from "@/features/caar/lib/reseau-merge";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { RESEAU_LABELS, findAgence, makeFinder, reseauKey, type ReseauAjout, type ReseauSucc, type ReseauType } from "@/features/caar/data/reseau";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

/* Agences ajoutées à la main au réseau CAAR (réglage « caar:reseau:ajouts ») : chaque ajout garde qui, quand et dans quel fichier le code a été rencontré. */

const KEY = "caar:reseau:ajouts";
const SUCCS: readonly ReseauSucc[] = ["CHERAGA", "BOUZAREAH", "ANNABA", "CONSTANTINE", "ORAN"];

function read(value: unknown): ReseauAjout[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ReseauAjout[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const succ = SUCCS.find((key) => key === item.succ);
    if (typeof item.code !== "string" || !succ) return [];
    const text = (field: string): string => (typeof item[field] === "string" ? (item[field] as string) : "");
    return [{ code: item.code, succ, type: item.type === "AGA" ? "AGA" : "AGD", directeur: text("directeur"), adresse: text("adresse"), wilaya: text("wilaya"), ajoutePar: text("ajoutePar"), ajouteLe: text("ajouteLe"), fichier: text("fichier") }];
  });
}

/** Agences ajoutées à la main (sans contrôle d'accès : lecture interne pour le contrôle des fichiers). */
export async function loadAjouts(): Promise<ReseauAjout[]> {
  return reseauForControl(await loadAjoutsBruts(), await loadEdits());
}

async function loadAjoutsBruts(): Promise<ReseauAjout[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return read(row?.value);
}

const EDITS_KEY = "caar:reseau:edits";

async function loadEdits(): Promise<CaarEdit[]> {
  const row = await db.setting.findUnique({ where: { key: EDITS_KEY } });
  if (!Array.isArray(row?.value)) return [];
  return (row.value as unknown[]).flatMap((entry): CaarEdit[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const succ = SUCCS.find((key) => key === item.succ);
    if (typeof item.code !== "string" || !succ) return [];
    const text = (field: string): string => (typeof item[field] === "string" ? (item[field] as string) : "");
    return [{ code: item.code, succ, type: item.type === "AGA" ? "AGA" : "AGD", directeur: text("directeur"), adresse: text("adresse"), wilaya: text("wilaya"), archive: item.archive === true, origine: item.origine === "ajout" ? "ajout" : "modifiee", majPar: text("majPar"), majLe: text("majLe") }];
  });
}

/** Réseau CAAR complet pour l'onglet « Réseau CAAR » (fichier d'origine, ajouts et modifications). */
export async function listReseauCaar(actor: AuthUser): Promise<ActionResult<CaarReseauRow[]>> {
  const guard = requireAccess(actor, "CAAR");
  if (!guard.success) return guard;
  return ok(mergeCaarReseau(await loadAjoutsBruts(), await loadEdits()));
}

/** Données d'une agence à ajouter ou à modifier dans le réseau CAAR. */
export interface SaveAgenceCaar {
  code: string;
  succ: ReseauSucc;
  type: ReseauType;
  directeur: string;
  adresse: string;
  wilaya: string;
  ancienCode: string;
}

/** Ajoute une agence au réseau CAAR ou corrige une agence existante (nom, type, adresse, code, succursale) ; écrit au journal avec l'avant et l'après. */
export async function saveAgenceCaar(actor: AuthUser, input: SaveAgenceCaar): Promise<ActionResult<CaarReseauRow>> {
  const guard = requireAccess(actor, "CAAR", "EDIT");
  if (!guard.success) return guard;
  if (!reseauKey(input.code)) return fail("Code agence invalide.", "VALIDATION");
  try {
    const ajouts = await loadAjoutsBruts();
    const edits = await loadEdits();
    const all = mergeCaarReseau(ajouts, edits);
    const before = input.ancienCode ? all.find((row) => reseauKey(row.code) === reseauKey(input.ancienCode)) : undefined;
    if (input.ancienCode && !before) return fail("Agence à modifier introuvable.", "NOT_FOUND");
    const clash = all.find((row) => reseauKey(row.code) === reseauKey(input.code));
    if (clash && (!before || reseauKey(before.code) !== reseauKey(input.code))) return fail("Ce code agence est déjà dans le réseau.", "CONFLICT");
    const now = new Date().toISOString();
    const edit: CaarEdit = { code: input.code.trim(), succ: input.succ, type: input.type, directeur: input.directeur, adresse: input.adresse, wilaya: input.wilaya, archive: false, origine: before && before.origine !== "ajout" ? "modifiee" : "ajout", majPar: actor.name, majLe: now };
    let next = edits.filter((e) => reseauKey(e.code) !== reseauKey(edit.code));
    if (before && reseauKey(before.code) !== reseauKey(edit.code)) next = [...next.filter((e) => reseauKey(e.code) !== reseauKey(before.code)), { ...edit, code: before.code, type: before.type, succ: before.succ, directeur: before.directeur, adresse: before.adresse, wilaya: before.wilaya, archive: true, origine: "modifiee" }];
    next.push(edit);
    const value = JSON.parse(JSON.stringify(next)) as never;
    await db.setting.upsert({ where: { key: EDITS_KEY }, create: { key: EDITS_KEY, value }, update: { value } });
    const label = (a: { code: string; succ: ReseauSucc; type: string; directeur: string }): string => `${a.code} – ${RESEAU_LABELS[a.succ]} (${a.type === "AGD" ? "agence directe" : "agent agréé"})${a.directeur ? ` – ${a.directeur}` : ""}`;
    await logAction(actor, before ? "Réseau CAAR : agence modifiée" : "Réseau CAAR : agence ajoutée", before ? `${label(before)} → ${label(edit)}` : label(edit));
    const row = mergeCaarReseau(ajouts, next).find((r) => reseauKey(r.code) === reseauKey(edit.code));
    return row ? ok(row) : fail("L'agence n'a pas pu être enregistrée.", "DATABASE");
  } catch (error) {
    console.error("[caar] réseau :", error);
    return fail("L'agence n'a pas pu être enregistrée.", "DATABASE");
  }
}

/** Retire une agence du réseau CAAR (archivage : elle n'est plus reconnue par le contrôle) ou la réactive. Jamais supprimée définitivement. */
export async function archiveAgenceCaar(actor: AuthUser, input: { code: string; archive: boolean }): Promise<ActionResult<CaarReseauRow>> {
  const guard = requireAccess(actor, "CAAR", "EDIT");
  if (!guard.success) return guard;
  try {
    const ajouts = await loadAjoutsBruts();
    const edits = await loadEdits();
    const current = mergeCaarReseau(ajouts, edits).find((row) => reseauKey(row.code) === reseauKey(input.code));
    if (!current) return fail("Agence introuvable.", "NOT_FOUND");
    const edit: CaarEdit = { code: current.code, succ: current.succ, type: current.type, directeur: current.directeur, adresse: current.adresse, wilaya: current.wilaya, archive: input.archive, origine: current.origine === "ajout" ? "ajout" : "modifiee", majPar: actor.name, majLe: new Date().toISOString() };
    const next = [...edits.filter((e) => reseauKey(e.code) !== reseauKey(edit.code)), edit];
    const value = JSON.parse(JSON.stringify(next)) as never;
    await db.setting.upsert({ where: { key: EDITS_KEY }, create: { key: EDITS_KEY, value }, update: { value } });
    await logAction(actor, input.archive ? "Réseau CAAR : agence retirée" : "Réseau CAAR : agence réactivée", `${current.code} – ${RESEAU_LABELS[current.succ]}${current.directeur ? ` – ${current.directeur}` : ""}`);
    const row = mergeCaarReseau(ajouts, next).find((r) => reseauKey(r.code) === reseauKey(edit.code));
    return row ? ok(row) : fail("Opération impossible.", "DATABASE");
  } catch (error) {
    console.error("[caar] retrait :", error);
    return fail("Opération impossible.", "DATABASE");
  }
}

/** Agences ajoutées à la main, pour l'affichage du réseau. */
export async function listAjouts(actor: AuthUser): Promise<ActionResult<ReseauAjout[]>> {
  const guard = requireAccess(actor, "CAAR");
  if (!guard.success) return guard;
  return ok(await loadAjouts());
}

/** Données d'une agence à ajouter. */
export interface NewAgence {
  code: string;
  succ: ReseauSucc;
  type: ReseauType;
  directeur: string;
  adresse: string;
  wilaya: string;
  fichier: string;
}

/** Ajoute un code d'agence rencontré dans un fichier mais absent du réseau, avec l'auteur et la date (écrit au journal). */
export async function addAgence(actor: AuthUser, input: NewAgence): Promise<ActionResult<ReseauAjout>> {
  const guard = requireAccess(actor, "CAAR", "EDIT");
  if (!guard.success) return guard;
  if (!reseauKey(input.code)) return fail("Code agence invalide.", "VALIDATION");
  const existing = await loadAjoutsBruts();
  if (makeFinder(existing)(input.code) || findAgence(input.code)) return fail("Ce code agence est déjà dans le réseau.", "CONFLICT");
  const ajout: ReseauAjout = { ...input, code: input.code.trim(), ajoutePar: actor.name, ajouteLe: new Date().toISOString() };
  try {
    const value = JSON.parse(JSON.stringify([...existing, ajout])) as never;
    await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
    await logAction(actor, "Réseau CAAR : agence ajoutée", `${ajout.code} – ${RESEAU_LABELS[ajout.succ]} (${ajout.type === "AGD" ? "agence directe" : "agent agréé"})${ajout.directeur ? ` – ${ajout.directeur}` : ""} – code rencontré dans « ${ajout.fichier || "fichier non précisé"} »`);
    return ok(ajout);
  } catch (error) {
    console.error("[caar] ajout d'agence :", error);
    return fail("L'agence n'a pas pu être ajoutée.", "DATABASE");
  }
}
