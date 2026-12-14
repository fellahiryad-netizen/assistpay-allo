import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { listIssued } from "@/features/billing/services/billing-service";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

/** Fichier Excel conservé pour un partenaire (sans son contenu). */
export interface PartnerFileInfo {
  id: string;
  libelle: string;
  /** Mois concerné (AAAA-MM). */
  mois: string;
  name: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
}

/** Factures globales GAM d'une période : de quoi retélécharger le détail Excel. */
export interface GamHistoryItem {
  periode: string;
  conv: { id: string; num: string; ttc: number } | null;
  takaful: { id: string; num: string; ttc: number } | null;
  date: string | null;
}

/** Factures BDG CAAT d'une période : une par succursale, de quoi retélécharger l'Excel du mois. */
export interface CaatHistoryItem {
  periode: string;
  date: string | null;
  items: Array<{ id: string; succ: string; num: string; num2: string; ttc: number }>;
}

/** Historique des fichiers établis pour les partenaires BDG. */
export interface PartnerHistory {
  gam: GamHistoryItem[];
  caatFactures: CaatHistoryItem[];
  caat: PartnerFileInfo[];
}

/** Taille maximale d'un fichier conservé (limite des envois du serveur). */
const PARTNER_FILE_MAX = 3_500_000;

/**
 * Conserve un fichier Excel établi pour un partenaire (par mois). Un fichier identique (même mois, nom et contenu) n'est pas dupliqué.
 * Sans effet bloquant : une erreur est journalisée mais ne gêne pas l'export en cours.
 */
export async function savePartnerFile(actor: AuthUser, input: { partenaire: "CAAT"; libelle: string; mois: string; name: string; data: Uint8Array }): Promise<ActionResult<{ saved: boolean }>> {
  if (input.data.byteLength === 0 || input.data.byteLength > PARTNER_FILE_MAX) return ok({ saved: false });
  try {
    const candidates = await db.partnerFile.findMany({ where: { partenaire: input.partenaire, mois: input.mois, name: input.name, size: input.data.byteLength }, select: { data: true } });
    if (candidates.some((row: { data: Uint8Array }) => Buffer.compare(Buffer.from(row.data), Buffer.from(input.data)) === 0)) return ok({ saved: false });
    await db.partnerFile.create({ data: { partenaire: input.partenaire, libelle: input.libelle, mois: input.mois, name: input.name, size: input.data.byteLength, data: input.data, uploadedBy: actor.name } });
    await logAction(actor, "Fichier partenaire conservé", `${input.partenaire} – ${input.libelle} – ${input.mois} – ${input.name}`);
    return ok({ saved: true });
  } catch (error) {
    console.error("[bdg] fichier partenaire non conservé :", error);
    return fail("Le fichier n'a pas pu être conservé dans l'historique.", "DATABASE");
  }
}

/** Historique partenaire : factures GAM établies (détail Excel régénéré à la demande) et fichiers CAAT conservés par mois. */
export async function listPartnerHistory(actor: AuthUser): Promise<ActionResult<PartnerHistory>> {
  const guard = requireAccess(actor, "BDG");
  if (!guard.success) return guard;
  const issued = await listIssued(actor, "gam");
  if (!issued.success) return issued;
  const byPeriod = new Map<string, GamHistoryItem>();
  for (const doc of issued.data) {
    const periode = doc.perTxt || (doc.date ? doc.date.slice(0, 7) : "Sans période");
    const entry = byPeriod.get(periode) ?? { periode, conv: null, takaful: null, date: doc.date };
    const slot = { id: doc.id, num: doc.num, ttc: doc.ttc };
    if (/takaful/i.test(doc.presetLabel)) entry.takaful = slot;
    else entry.conv = slot;
    if (doc.date && (!entry.date || doc.date > entry.date)) entry.date = doc.date;
    byPeriod.set(periode, entry);
  }
  const gam = [...byPeriod.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const bdg = await listIssued(actor, "bdg");
  if (!bdg.success) return bdg;
  const caatByPeriod = new Map<string, CaatHistoryItem>();
  for (const doc of bdg.data) {
    if (doc.client !== "CAAT" || !/CAAT/i.test(doc.presetLabel)) continue;
    const periode = doc.perTxt || (doc.date ? doc.date.slice(0, 7) : "Sans période");
    const entry = caatByPeriod.get(periode) ?? { periode, date: doc.date, items: [] };
    entry.items.push({ id: doc.id, succ: doc.succ, num: doc.num, num2: doc.num2, ttc: doc.ttc });
    if (doc.date && (!entry.date || doc.date > entry.date)) entry.date = doc.date;
    caatByPeriod.set(periode, entry);
  }
  const caatFactures = [...caatByPeriod.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  for (const entry of caatFactures) entry.items.sort((a, b) => a.succ.localeCompare(b.succ, "fr"));
  try {
    const rows = await db.partnerFile.findMany({
      where: { partenaire: "CAAT" },
      select: { id: true, libelle: true, mois: true, name: true, size: true, uploadedBy: true, createdAt: true },
      orderBy: [{ mois: "desc" }, { createdAt: "desc" }],
      take: 500,
    });
    const caat = rows.map((row: { id: string; libelle: string; mois: string; name: string; size: number; uploadedBy: string; createdAt: Date }) => ({
      id: row.id,
      libelle: row.libelle,
      mois: row.mois,
      name: row.name,
      size: row.size,
      uploadedBy: row.uploadedBy,
      createdAt: row.createdAt.toISOString(),
    }));
    return ok({ gam, caatFactures, caat });
  } catch (error) {
    console.error("[bdg] historique partenaire illisible :", error);
    return fail("L'historique des fichiers n'a pas pu être lu.", "DATABASE");
  }
}

/** Contenu d'un fichier partenaire conservé (téléchargement). */
export async function readPartnerFile(actor: AuthUser, id: string): Promise<ActionResult<{ name: string; data: Uint8Array }>> {
  const guard = requireAccess(actor, "BDG");
  if (!guard.success) return guard;
  try {
    const row = await db.partnerFile.findUnique({ where: { id } });
    if (!row) return fail("Fichier introuvable.", "NOT_FOUND");
    return ok({ name: row.name, data: new Uint8Array(row.data) });
  } catch (error) {
    console.error("[bdg] lecture du fichier partenaire impossible :", error);
    return fail("Le fichier n'a pas pu être lu.", "DATABASE");
  }
}
