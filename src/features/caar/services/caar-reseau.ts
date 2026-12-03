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
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return read(row?.value);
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
  const existing = await loadAjouts();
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
