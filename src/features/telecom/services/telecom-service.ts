import { db } from "@/lib/db";
import { can } from "@/features/access/services/access-rules";
import { requireTreasury } from "@/features/treasury/services/treasury-access";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { OPERATORS, operatorOf, readDpMonths, parseTelecom, type TelecomEntry, type TelecomSuggestion } from "@/features/telecom/lib/telecom";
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
  periodeFin: string;
  montant: number;
  echeance: string;
  recueLe: string;
  payeLe: string;
  commentaire: string;
}

/** Suivi des factures et paiements d'opérateurs : ouvert à tout utilisateur connecté. */
export async function listTelecom(actor: AuthUser): Promise<ActionResult<TelecomEntry[]>> {
  if (!actor) return fail("Votre session a expiré, reconnectez-vous.", "UNAUTHENTICATED");
  try {
    return ok(await read());
  } catch (error) {
    console.error("[telecom] lecture :", error);
    return fail("Le suivi télécom n'a pas pu être lu.", "DATABASE");
  }
}

/** Ajoute (sans `id`) ou modifie (avec `id`) une entrée du suivi télécom ; l'opération est écrite au journal. */
export async function saveTelecom(actor: AuthUser, input: TelecomInput, id?: string): Promise<ActionResult<TelecomEntry[]>> {
  try {
    const entries = await read();
    const now = new Date().toISOString();
    const base = { operateur: input.operateur, ligne: input.ligne.trim(), periode: input.periode, periodeFin: input.periodeFin > input.periode ? input.periodeFin : "", montant: Math.round(input.montant * 100) / 100, echeance: input.echeance, recueLe: input.recueLe, payeLe: input.payeLe, commentaire: input.commentaire.trim(), par: actor.name, le: now };
    if (id) {
      const index = entries.findIndex((entry) => entry.id === id);
      if (index < 0) return fail("Cette ligne n'existe plus.", "NOT_FOUND");
      entries[index] = { id, ...base };
    } else {
      entries.push({ id: `tel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ...base });
    }
    await save(entries);
    await logAction(actor, id ? "Suivi télécom modifié" : "Suivi télécom ajouté", `${base.operateur} ${base.periode}${base.periodeFin ? ` à ${base.periodeFin}` : ""}${base.ligne ? ` (${base.ligne})` : ""} – ${formatDA(base.montant)}${base.payeLe ? ` payé le ${base.payeLe}` : ""}`);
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

/**
 * Paiements télécom déjà passés ailleurs dans l'appli et pas encore repris dans le suivi : demandes de paiement (si accès « Demandes ») et
 * virements du relevé (si accès « Relevé »). Lecture seule : l'utilisateur décide de les reprendre.
 */
export async function telecomSuggestions(actor: AuthUser): Promise<ActionResult<TelecomSuggestion[]>> {
  try {
    const known = await read();
    const seen = new Set(known.filter((entry) => entry.payeLe).map((entry) => `${entry.operateur}|${entry.payeLe}|${entry.montant.toFixed(2)}`));
    const out: TelecomSuggestion[] = [];
    if (can(actor, "DP")) {
      const rows = await db.paymentRequest.findMany({ where: { archived: false, beneficiaire: { not: "" } }, orderBy: { date: "desc" }, take: 400 });
      for (const row of rows) {
        const operateur = operatorOf(row.beneficiaire);
        if (!operateur || !row.date) continue;
        const months = readDpMonths(row.extra);
        out.push({ source: "Demande de paiement", operateur, periode: months?.periode ?? "", periodeFin: months?.periodeFin ?? "", ligne: months?.ligne ?? "", date: row.date.toISOString().slice(0, 10), montant: Number(row.montant), libelle: `${row.ref || `DP ${row.num}`} – ${row.beneficiaire}` });
      }
    }
    if (can(actor, "RELEVE")) {
      const rows = await db.bankStatementLine.findMany({ where: { sens: "DEBIT", OR: [{ libelle: { contains: "TELE", mode: "insensitive" } }, { libelle: { contains: "MOBILIS", mode: "insensitive" } }, { libelle: { contains: "OOREDOO", mode: "insensitive" } }] }, orderBy: { date: "desc" }, take: 200 });
      for (const row of rows) {
        const operateur = operatorOf(row.libelle);
        if (!operateur) continue;
        out.push({ source: "Relevé bancaire", operateur, periode: "", periodeFin: "", ligne: "", date: row.date.toISOString().slice(0, 10), montant: Number(row.montant), libelle: row.libelle.slice(0, 90) });
      }
    }
    // Un paiement présent dans une demande et dans le relevé (même opérateur, même montant) n'est proposé qu'une fois : la demande d'abord.
    const unique: TelecomSuggestion[] = [];
    const requested = new Set(out.filter((item) => item.source === "Demande de paiement").map((item) => `${item.operateur}|${item.montant.toFixed(2)}`));
    for (const item of out) {
      if (seen.has(`${item.operateur}|${item.date}|${item.montant.toFixed(2)}`)) continue;
      if (item.source === "Relevé bancaire" && requested.has(`${item.operateur}|${item.montant.toFixed(2)}`)) continue;
      unique.push(item);
    }
    return ok(unique.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40));
  } catch (error) {
    console.error("[telecom] propositions :", error);
    return fail("Les paiements déjà passés n'ont pas pu être cherchés.", "DATABASE");
  }
}
