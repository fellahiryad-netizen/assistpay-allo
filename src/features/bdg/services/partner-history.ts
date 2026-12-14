import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { listIssued } from "@/features/billing/services/billing-service";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

/** Fichier Excel conservé pour un partenaire (sans son contenu) ; `libelle` = succursale. */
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

/** Historique des fichiers établis pour les partenaires BDG. */
export interface PartnerHistory {
  gam: GamHistoryItem[];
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
  try {
    const rows = await db.partnerFile.findMany({
      where: { partenaire: "CAAT" },
      select: { id: true, libelle: true, mois: true, name: true, size: true, uploadedBy: true, createdAt: true },
      orderBy: [{ mois: "desc" }, { libelle: "asc" }, { createdAt: "desc" }],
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
    return ok({ gam, caat });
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

/** Conserve le fichier Excel d'une succursale CAAT pour un mois (AAAA-MM). Droit « BDG » en modification. */
export async function uploadPartnerFile(actor: AuthUser, input: { mois: string; succursale: string; name: string; data: Uint8Array }): Promise<ActionResult<{ saved: boolean }>> {
  const guard = requireAccess(actor, "BDG", "EDIT");
  if (!guard.success) return guard;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.mois)) return fail("Mois invalide.", "VALIDATION");
  if (!input.succursale.trim()) return fail(`Succursale manquante pour « ${input.name} ».`, "VALIDATION");
  if (input.data.byteLength === 0) return fail(`« ${input.name} » est vide.`, "VALIDATION");
  if (input.data.byteLength > PARTNER_FILE_MAX) return fail(`« ${input.name} » dépasse 3,5 Mo : il ne peut pas être conservé dans le CRM.`, "VALIDATION");
  return savePartnerFile(actor, { partenaire: "CAAT", libelle: input.succursale.trim().slice(0, 80), mois: input.mois, name: input.name, data: input.data });
}

/** Succursales déjà présentes dans l'historique (pour reconnaître celles qui ne sont pas dans la liste de base). */
export async function listPartnerSuccursales(): Promise<string[]> {
  try {
    const rows = await db.partnerFile.findMany({ where: { partenaire: "CAAT" }, select: { libelle: true }, distinct: ["libelle"] });
    return rows.map((row: { libelle: string }) => row.libelle);
  } catch {
    return [];
  }
}
