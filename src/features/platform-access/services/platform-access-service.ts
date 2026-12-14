import { canSeePlatformAccess } from "@/features/platform-access/access";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { writeWorkbook } from "@/lib/spreadsheet";
import { todayIso } from "@/utils/dates";
import type { ArchiveAccountInput, PlatformAccountInput } from "@/features/platform-access/schemas";
import { CATEGORIE_LABELS, CATEGORIES, PLATEFORMES, type Categorie, type PlatformAccountItem, type Plateforme } from "@/features/platform-access/types";
import { fail, ok, type ActionResult } from "@/types";

function guard(actor: AuthUser): ActionResult<true> {
  return canSeePlatformAccess(actor) ? ok(true) : fail("Cet onglet est réservé à la direction et à l'administrateur du suivi.", "FORBIDDEN");
}

interface Row {
  id: string;
  plateforme: string;
  succursale: string;
  categorie: string;
  code: string;
  nom: string;
  identifiant: string;
  motDePasse: string;
  note: string;
  archive: boolean;
  updatedAt: Date;
}

function toItem(row: Row): PlatformAccountItem {
  const plateforme = (PLATEFORMES as readonly string[]).includes(row.plateforme) ? (row.plateforme as Plateforme) : "CAAR";
  const categorie = (CATEGORIES as readonly string[]).includes(row.categorie) ? (row.categorie as Categorie) : "AUTRE";
  return { id: row.id, plateforme, succursale: row.succursale, categorie, code: row.code, nom: row.nom, identifiant: row.identifiant, motDePasse: row.motDePasse, note: row.note, archive: row.archive, updatedAt: row.updatedAt.toISOString() };
}

/** Liste des comptes d'accès (CAAR et CAAT), archivés compris. */
export async function listPlatformAccounts(actor: AuthUser): Promise<ActionResult<PlatformAccountItem[]>> {
  const denied = guard(actor);
  if (!denied.success) return denied;
  try {
    const rows: Row[] = await db.platformAccount.findMany({ orderBy: [{ plateforme: "asc" }, { succursale: "asc" }, { categorie: "asc" }, { code: "asc" }, { nom: "asc" }] });
    return ok(rows.map(toItem));
  } catch (error) {
    console.error("[acces-plateforme] lecture :", error);
    return fail("Les accès n'ont pas pu être chargés.", "DATABASE");
  }
}

/** Ajoute une agence (ou un compte) ou modifie une fiche existante. Le mot de passe n'est jamais écrit dans le journal. */
export async function savePlatformAccount(actor: AuthUser, input: PlatformAccountInput): Promise<ActionResult<{ id: string }>> {
  const denied = guard(actor);
  if (!denied.success) return denied;
  const label = `${input.plateforme} – ${input.succursale} – ${input.code ? `${input.code} ` : ""}${input.nom}`;
  const data = { plateforme: input.plateforme, succursale: input.succursale.toUpperCase(), categorie: input.categorie, code: input.code, nom: input.nom, identifiant: input.identifiant, motDePasse: input.motDePasse, note: input.note };
  try {
    if (!input.id) {
      const created: { id: string } = await db.platformAccount.create({ data, select: { id: true } });
      await logAction(actor, "Accès plateforme : agence ajoutée", label, true, { entity: "PlatformAccount", entityId: created.id, avant: {}, apres: { identifiant: data.identifiant, motDePasse: data.motDePasse ? "renseigné" : "vide" } });
      return ok({ id: created.id });
    }
    const before: Row | null = await db.platformAccount.findUnique({ where: { id: input.id } });
    if (!before) return fail("Cette fiche n'existe plus.", "NOT_FOUND");
    await db.platformAccount.update({ where: { id: input.id }, data });
    const changed: string[] = [];
    if (before.identifiant !== data.identifiant) changed.push("identifiant");
    if (before.motDePasse !== data.motDePasse) changed.push("mot de passe");
    if (before.nom !== data.nom || before.code !== data.code || before.succursale !== data.succursale || before.categorie !== data.categorie || before.note !== data.note) changed.push("fiche");
    await logAction(actor, "Accès plateforme : fiche modifiée", `${label} (${changed.join(", ") || "aucun changement"})`, true, {
      entity: "PlatformAccount",
      entityId: input.id,
      avant: { identifiant: before.identifiant, motDePasse: before.motDePasse ? "renseigné" : "vide" },
      apres: { identifiant: data.identifiant, motDePasse: before.motDePasse !== data.motDePasse ? "modifié" : data.motDePasse ? "renseigné" : "vide" },
    });
    return ok({ id: input.id });
  } catch (error) {
    console.error("[acces-plateforme] enregistrement :", error);
    return fail("La fiche n'a pas pu être enregistrée.", "DATABASE");
  }
}

/** Archive une fiche (agence fermée) ou la remet en service. Rien n'est supprimé. */
export async function archivePlatformAccount(actor: AuthUser, input: ArchiveAccountInput): Promise<ActionResult<{ id: string }>> {
  const denied = guard(actor);
  if (!denied.success) return denied;
  try {
    const before: Row | null = await db.platformAccount.findUnique({ where: { id: input.id } });
    if (!before) return fail("Cette fiche n'existe plus.", "NOT_FOUND");
    await db.platformAccount.update({ where: { id: input.id }, data: { archive: input.archive } });
    await logAction(actor, input.archive ? "Accès plateforme : fiche archivée" : "Accès plateforme : fiche remise en service", `${before.plateforme} – ${before.succursale} – ${before.code} ${before.nom}`.replace(/\s+/g, " ").trim(), true, { entity: "PlatformAccount", entityId: input.id, avant: { archive: before.archive }, apres: { archive: input.archive } });
    return ok({ id: input.id });
  } catch (error) {
    console.error("[acces-plateforme] archivage :", error);
    return fail("La fiche n'a pas pu être modifiée.", "DATABASE");
  }
}

/** Signature des fichiers produits pour l'administrateur du suivi. */
const FILE_AUTHOR = "FELLAHI Riad";

/**
 * Extraction Excel des accès (une feuille par plateforme, archivées comprises). L'extraction est écrite dans le journal :
 * le fichier contient les mots de passe, il faut savoir qui l'a sorti et quand.
 */
export async function exportPlatformAccounts(actor: AuthUser, scope: Plateforme | "ALL"): Promise<ActionResult<{ name: string; data: Uint8Array }>> {
  const listed = await listPlatformAccounts(actor);
  if (!listed.success) return listed;
  const platforms: Plateforme[] = scope === "ALL" ? [...PLATEFORMES] : [scope];
  const sheets = platforms.map((plateforme) => ({
    name: `Accès ${plateforme}`,
    widths: [26, 22, 10, 44, 38, 22, 36, 10],
    rows: [
      ["Succursale", "Type de compte", "Code", "Agence", "Identifiant", "Mot de passe", "Remarque", "Archivée"],
      ...listed.data.filter((account) => account.plateforme === plateforme).map((account) => [account.succursale, CATEGORIE_LABELS[account.categorie], account.code, account.nom, account.identifiant, account.motDePasse, account.note, account.archive ? "oui" : ""]),
    ],
  }));
  const count = sheets.reduce((sum, sheet) => sum + sheet.rows.length - 1, 0);
  const label = scope === "ALL" ? "CAAR et CAAT" : scope;
  await logAction(actor, "Accès plateforme : extraction Excel", `${label} – ${count} compte(s)`, true);
  const date = todayIso().split("-").reverse().join("-");
  return ok({ name: `Accès plateforme ${label} - ${FILE_AUTHOR} - ${date}.xlsx`, data: writeWorkbook(sheets, { author: FILE_AUTHOR, title: `Accès plateforme ${label}` }) });
}
