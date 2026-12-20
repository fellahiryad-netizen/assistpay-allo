import { db } from "@/lib/db";
import { requireTreasury } from "@/features/treasury/services/treasury-access";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { OPERATORS, parseTelecom, type TelecomEntry } from "@/features/telecom/lib/telecom";
import { fail, ok, type ActionResult } from "@/types";
import { formatDA } from "@/utils/format";

const KEY = "telecom:suivi";

async function read(): Promise<TelecomEntry[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return parseTelecom(row?.value);
}

async function save(entries: TelecomEntry[]): Promise<void> {
  const value = JSON.parse(JSON.stringify(entries)) as never;
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Saisie d'une facture ou d'un paiement télécom. */
export interface TelecomInput {
  operateur: (typeof OPERATORS)[number];
  ligne: string;
  periode: string;
  montant: number;
  echeance: string;
  recueLe: string;
  payeLe: string;
  commentaire: string;
}

/** Suivi des factures et paiements d'opérateurs (Administrateur, Direction, Comptable). */
export async function listTelecom(actor: AuthUser): Promise<ActionResult<TelecomEntry[]>> {
  const guard = requireTreasury(actor);
  if (!guard.success) return guard;
  try {
    return ok(await read());
  } catch (error) {
    console.error("[telecom] lecture :", error);
    return fail("Le suivi télécom n'a pas pu être lu.", "DATABASE");
  }
}

/** Ajoute (sans `id`) ou modifie (avec `id`) une entrée du suivi télécom ; l'opération est écrite au journal. */
export async function saveTelecom(actor: AuthUser, input: TelecomInput, id?: string): Promise<ActionResult<TelecomEntry[]>> {
  const guard = requireTreasury(actor);
  if (!guard.success) return guard;
  try {
    const entries = await read();
    const now = new Date().toISOString();
    const base = { operateur: input.operateur, ligne: input.ligne.trim(), periode: input.periode, montant: Math.round(input.montant * 100) / 100, echeance: input.echeance, recueLe: input.recueLe, payeLe: input.payeLe, commentaire: input.commentaire.trim(), par: actor.name, le: now };
    if (id) {
      const index = entries.findIndex((entry) => entry.id === id);
      if (index < 0) return fail("Cette ligne n'existe plus.", "NOT_FOUND");
      entries[index] = { id, ...base };
    } else {
      entries.push({ id: `tel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ...base });
    }
    await save(entries);
    await logAction(actor, id ? "Suivi télécom modifié" : "Suivi télécom ajouté", `${base.operateur} ${base.periode}${base.ligne ? ` (${base.ligne})` : ""} – ${formatDA(base.montant)}${base.payeLe ? ` payé le ${base.payeLe}` : ""}`);
    return ok(entries);
  } catch (error) {
    console.error("[telecom] enregistrement :", error);
    return fail("L'enregistrement a échoué.", "DATABASE");
  }
}

/** Supprime une entrée du suivi télécom (Administrateur et Direction seulement) ; trace au journal. */
export async function deleteTelecom(actor: AuthUser, id: string): Promise<ActionResult<TelecomEntry[]>> {
  const guard = requireTreasury(actor, "settings");
  if (!guard.success) return guard;
  try {
    const entries = await read();
    const entry = entries.find((item) => item.id === id);
    if (!entry) return fail("Cette ligne n'existe plus.", "NOT_FOUND");
    const rest = entries.filter((item) => item.id !== id);
    await save(rest);
    await logAction(actor, "Suivi télécom supprimé", `${entry.operateur} ${entry.periode}${entry.ligne ? ` (${entry.ligne})` : ""} – ${formatDA(entry.montant)}`, true);
    return ok(rest);
  } catch (error) {
    console.error("[telecom] suppression :", error);
    return fail("La suppression a échoué.", "DATABASE");
  }
}
