import { db } from "@/lib/db";
import { writeWorkbook, type SheetToWrite } from "@/lib/spreadsheet";
import type { Prisma } from "@/generated/prisma/client";
import { requireAccess, requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import { DEFAULT_REFUND_COMPANIES, normalizeCompany, readRefund, refundStatus, requestDate, summarizeRefunds, type RefundCompany, type RefundRow } from "@/features/refunds/lib/refunds";
import { fail, ok, type ActionResult } from "@/types";
import { toIsoDate, todayIso } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";

const KEY = "remboursements";

function parseCompanies(value: Prisma.JsonValue | undefined): RefundCompany[] | null {
  const list = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).compagnies : null;
  if (!Array.isArray(list)) return null;
  const out: RefundCompany[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const nom = typeof record.nom === "string" ? normalizeCompany(record.nom) : "";
    if (!nom) continue;
    out.push({ nom, succursales: Array.isArray(record.succursales) ? record.succursales.map(String).map((name) => name.trim()).filter(Boolean) : [] });
  }
  return out.length ? out : null;
}

/** Compagnies proposées pour un remboursement : liste enregistrée, sinon CAAT, CAAR, GAM et TRUST. */
export async function getRefundCompanies(): Promise<RefundCompany[]> {
  try {
    const row = await db.setting.findUnique({ where: { key: KEY } });
    const stored = parseCompanies(row?.value);
    const defaults = DEFAULT_REFUND_COMPANIES.map((company) => ({ ...company, succursales: [...company.succursales] }));
    // Une compagnie proposée par défaut qui manque dans la liste enregistrée (ajoutée depuis) est ajoutée à la fin.
    return stored ? [...stored, ...defaults.filter((company) => !stored.some((entry) => entry.nom === company.nom))] : defaults;
  } catch {
    return DEFAULT_REFUND_COMPANIES.map((company) => ({ ...company, succursales: [...company.succursales] }));
  }
}

/** Ajoute une compagnie d'assurance (avec, si besoin, ses succursales) : elle apparaît aussitôt dans les demandes de paiement. Administrateur. */
export async function addRefundCompany(actor: AuthUser, input: { nom: string; succursales: string[] }): Promise<ActionResult<RefundCompany[]>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  const nom = normalizeCompany(input.nom);
  if (!nom) return fail("Indiquez le nom de la compagnie.", "VALIDATION");
  const companies = await getRefundCompanies();
  if (companies.some((company) => company.nom === nom)) return fail(`La compagnie « ${nom} » existe déjà.`, "CONFLICT");
  const succursales = [...new Set(input.succursales.map((name) => name.trim()).filter(Boolean))];
  const next = [...companies, { nom, succursales }];
  const value = JSON.parse(JSON.stringify({ compagnies: next, maj: { le: new Date().toISOString(), nom: actor.name } })) as Prisma.InputJsonObject;
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  await logAction(actor, "Compagnie de remboursement ajoutée", `${nom}${succursales.length ? ` (${succursales.length} succursales)` : ""}`);
  return ok(next);
}

/** Filtres de l'extraction des remboursements. */
export interface RefundFilters {
  annee: number | null;
  compagnie: string;
  /** Succursale seule (fichier à envoyer à une succursale) ; vide = toutes. */
  succursale?: string;
}

/** Remboursements enregistrés dans les demandes de paiement, filtrés par année et compagnie. */
export async function listRefunds(actor: AuthUser, filters: RefundFilters): Promise<ActionResult<{ rows: RefundRow[]; years: number[]; incomplete: number; succursales: string[] }>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  try {
    // Les anciennes demandes (importées, « archivées ») comptent aussi : ce sont de vrais remboursements en cours de classement.
    const requests = await db.paymentRequest.findMany({ orderBy: [{ date: "desc" }, { num: "desc" }] });
    const all: RefundRow[] = [];
    let incomplete = 0;
    for (const request of requests) {
      if (refundStatus(request.extra, request.nature) === "incomplet") incomplete += 1;
      const info = readRefund(request.extra);
      if (!info) continue;
      all.push({
        id: request.id,
        ref: request.ref,
        date: requestDate(toIsoDate(request.date), request.extra),
        beneficiaire: request.beneficiaire,
        montant: decimalToNumber(request.montant),
        nature: request.nature,
        compagnie: info.compagnie,
        succursale: info.succursale,
        agence: info.agence ?? "",
        statut: request.status === "a_valider" ? "À valider" : "Émise",
      });
    }
    const years = [...new Set(all.map((row) => Number((row.date ?? "").slice(0, 4))).filter((year) => year > 2000))].sort((a, b) => b - a);
    const byCompany = all.filter((row) => (!filters.annee || (row.date ?? "").startsWith(String(filters.annee))) && (!filters.compagnie || row.compagnie === filters.compagnie));
    const succursales = [...new Set(byCompany.map((row) => row.succursale).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
    const rows = filters.succursale ? byCompany.filter((row) => row.succursale === filters.succursale) : byCompany;
    return ok({ rows, years, incomplete, succursales });
  } catch (error) {
    console.error("[remboursements] liste :", error);
    return fail("Les remboursements n'ont pas pu être chargés.", "DATABASE");
  }
}

/** Classeur Excel des remboursements : synthèse, détail par compagnie et, pour CAAT/CAAR, par succursale. Signé du nom du compte connecté. */
export async function refundsWorkbook(actor: AuthUser, filters: RefundFilters): Promise<ActionResult<{ name: string; bytes: Uint8Array }>> {
  const listed = await listRefunds(actor, filters);
  if (!listed.success) return listed;
  const rows = listed.data.rows;
  const summary = summarizeRefunds(rows);
  const scope = `${filters.compagnie || "Toutes les compagnies"}${filters.succursale ? ` · ${filters.succursale}` : ""}${filters.annee ? ` · ${filters.annee}` : ""}`;
  const signature = `Établi par ${actor.name}, le ${formatDate(todayIso())}`;
  const total = rows.reduce((sum, row) => sum + row.montant, 0);
  const sheets: SheetToWrite[] = [];
  sheets.push({
    name: "Synthèse",
    widths: [30, 12, 20],
    moneyCols: [2],
    rows: [
      ["Remboursements clients — synthèse"],
      [scope],
      [],
      ["Compagnie", "Nombre", "Montant (DA)"],
      ...summary.byCompany.map((item): Array<string | number> => [item.label, item.count, item.total]),
      ["TOTAL", rows.length, Math.round(total * 100) / 100],
      [],
      [signature],
    ],
  });
  for (const group of filters.succursale ? [] : summary.bySuccursale) {
    sheets.push({
      name: `${group.compagnie} par succursale`,
      widths: [30, 12, 20],
      moneyCols: [2],
      rows: [
        [`${group.compagnie} — remboursements par succursale`],
        [scope],
        [],
        ["Succursale", "Nombre", "Montant (DA)"],
        ...group.rows.map((item): Array<string | number> => [item.label, item.count, item.total]),
        ["TOTAL", group.rows.reduce((sum, item) => sum + item.count, 0), Math.round(group.rows.reduce((sum, item) => sum + item.total, 0) * 100) / 100],
        [],
        [signature],
      ],
    });
  }
  const detailHeader = ["N° demande", "Date", "Compagnie", "Succursale", "Agence", "Bénéficiaire", "Nature", "Montant (DA)", "État"];
  const detail = (list: RefundRow[]): Array<Array<string | number>> => list.map((row) => [row.ref, row.date ? formatDate(row.date) : "", row.compagnie, row.succursale, row.agence ?? "", row.beneficiaire, row.nature, row.montant, row.statut]);
  for (const company of summary.byCompany) {
    const list = rows.filter((row) => row.compagnie === company.label).sort((a, b) => a.succursale.localeCompare(b.succursale, "fr") || (a.date ?? "").localeCompare(b.date ?? ""));
    sheets.push({ name: `Détail ${company.label}`, widths: [14, 12, 12, 18, 22, 34, 40, 18, 12], moneyCols: [7], rows: [[`${company.label} — détail des remboursements`], [scope], [], detailHeader, ...detail(list), ["TOTAL", "", "", "", "", "", "", company.total, ""], [], [signature]] });
  }
  if (sheets.length === 1) sheets.push({ name: "Détail", rows: [detailHeader, ...detail(rows)] });
  const bytes = writeWorkbook(sheets, { author: actor.name, title: "Remboursements clients" });
  await logAction(actor, filters.succursale ? "Export Excel des remboursements d'une succursale" : "Export Excel des remboursements", `${scope} – ${rows.length} remboursement(s) – ${formatDA(total)}`, true);
  return ok({ name: `Remboursements_${filters.compagnie || "toutes_compagnies"}${filters.succursale ? `_${filters.succursale}` : ""}_${filters.annee ?? "toutes_annees"}.xlsx`.replace(/\s+/g, "_"), bytes });
}
