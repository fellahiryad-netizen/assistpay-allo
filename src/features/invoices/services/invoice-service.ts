import { lotsOfInvoices } from "@/features/invoices/services/invoice-lots";
import { branchLabel } from "@/features/invoices/services/branch";
import { recordPayrollInHr } from "@/features/hr/services/hr-service";
import { fpInvoiceDeleted, fpSyncAmount } from "@/features/provider-invoices/services/fp-store";
import { notifyAdmins } from "@/features/system/services/admin-notices";
import { syncTransferAmount } from "@/features/transfers/services/transfer-service";
import { autoRequestForInvoice, detachDeletedInvoice, syncRequestsAmount } from "@/features/payment-requests/services/payment-request-service";
import { checkTwins } from "@/features/payment-requests/services/twin-check";
import { checkPaymentDate } from "@/features/payment-requests/services/payment-date-check";
import { db } from "@/lib/db";
import { jsonList } from "@/lib/json-list";
import type { Invoice, Prisma } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import type { GestureInput, InvoiceInput, InvoiceQuery, MarkPaidInput, SetStatusInput } from "@/features/invoices/schemas";
import { activityOf, activityToStore, explicitActivityOf, ACTIVITY_LABELS, type Activity } from "@/features/invoices/lib/activity";
import { activityHintsFor, loadActivityHints } from "@/features/invoices/services/activity-hints";
import { bdgSplitAmounts, bdgSplitProblem } from "@/features/invoices/lib/bdg-split";
import { familyWhere, SUPPLIER_FAMILIES, type SupplierFamily } from "@/features/invoices/lib/families";
import { extraWithActivity, extraWithTelecom } from "@/features/invoices/services/invoice-extra";
import { telecomInputProblem } from "@/features/telecom/lib/telecom";
import { toInvoiceDTO, decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { canOnInvoice, invoiceYear, isPayrollInvoice, moduleForSens, visibleSens } from "@/features/invoices/services/invoice-rules";
import {
  MODE_LABELS,
  SENS_LABELS,
  STATUS_LABELS,
  type InvoiceDTO,
  type InvoiceFilterOptions,
  type InvoiceListResult,
} from "@/features/invoices/types";
import { logAction, snapshotOf } from "@/features/journal/services/journal-service";
import { fail, ok, type ActionResult } from "@/types";
import { fromIsoDate } from "@/utils/dates";
import { cumulForAmount, cumulForInvoices } from "@/features/statement/services/cumul";
import { findCombinations, type CumulPart } from "@/features/invoices/lib/cumul";
import { formatDA } from "@/utils/format";
import { findPartCombos, type ComboPart } from "@/features/statement/lib/smart-combo";
import { branchOf } from "@/features/invoices/services/branch";
import { listAvoirBadges } from "@/features/avoirs/services/avoir-service";
import { classificationConditions, matchesSupplier } from "@/features/invoices/lib/classification";
import { checkSingleAdvance } from "@/features/invoices/services/advance-guard";
import { PARTNER_GROUPS } from "@/features/partners/services/partner-service";

/** Taille de page par défaut de la liste des factures. */
const DEFAULT_PAGE_SIZE = 100;
/** Plafond du choix « tout afficher ». */
const MAX_PAGE_SIZE = 1000;

/** Nombre de lignes par page choisi dans la liste. */
function pageSizeOf(n: InvoiceQuery["n"]): number {
  return n === "tout" ? MAX_PAGE_SIZE : n ? Number(n) : DEFAULT_PAGE_SIZE;
}
const NO_ACCESS = "Vous n'avez accès à aucune facture.";

/** Filtre de visibilité commun : sens autorisés et lignes de paie seulement avec l'accès RH. */
export function visibilityWhere(actor: AuthUser): Prisma.InvoiceWhereInput | null {
  const sens = visibleSens(actor);
  if (sens.length === 0) return null;
  return {
    sens: { in: sens },
    ...(can(actor, "RH") ? {} : { payroll: false }),
  };
}

function describe(invoice: { sens: "CREDIT" | "DEBIT"; tiers: string; numero: string; montant: number }): string {
  const numero = invoice.numero ? ` ${invoice.numero}` : "";
  return `${SENS_LABELS[invoice.sens]} – ${invoice.tiers}${numero} – ${formatDA(invoice.montant)}`;
}

/**
 * Recherche par montant : « 27500 », « 27 500,00 » ou « 27500.5 » (espaces, virgule et « DA » acceptés).
 * Sans décimales, tous les montants de la forme 27500,xx sont trouvés ; avec décimales, le montant exact.
 */
function amountConditions(q: string): Prisma.InvoiceWhereInput[] {
  const cleaned = q.replace(/[\s\u00a0\u202f]/g, "").replace(/da$/i, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return [];
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return [];
  return cleaned.includes(".") ? [{ montant: { gte: value - 0.005, lte: value + 0.005 } }] : [{ montant: { gte: value, lt: value + 1 } }];
}

/**
 * Recherche par montant dans une liste : le total de la facture, mais aussi le débours ou les frais (BDG) et le montant global.
 * Sans décimales, toutes les décimales sont acceptées ; avec décimales, le montant exact.
 */
export function amountFieldConditions(raw: string | undefined): Prisma.InvoiceWhereInput[] {
  if (!raw) return [];
  const cleaned = raw.replace(/[\s\u00a0\u202f]/g, "").replace(/da$/i, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return [{ id: "__aucun__" }];
  const value = Number(cleaned);
  const range = cleaned.includes(".") ? { gte: value - 0.005, lte: value + 0.005 } : { gte: value, lt: value + 1 };
  return [{ OR: [{ montant: range }, { debours: range }, { frais: range }, { montantGlobal: range }] }];
}

/** Bornes (en centimes) d'un montant saisi : exact avec décimales, sinon toute la plage « 27500,xx ». Null si la saisie n'est pas un montant. */
function centsRange(raw: string): { lo: number; hi: number } | null {
  const cleaned = raw.replace(/[\s\u00a0\u202f]/g, "").replace(/da$/i, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cleaned.includes(".") ? { lo: cents, hi: cents } : { lo: cents, hi: cents + 99 };
}

/**
 * Montant cumulé : un virement peut régler plusieurs factures d'un même tiers. Quand aucune facture ne porte le montant cherché,
 * on cherche les groupes de 2 ou 3 factures du même tiers dont la somme le donne. Lecture seule, aucune règle de calcul.
 * Le filtre de statut est ignoré (le virement a pu déjà régler ces factures).
 */
async function cumulatedMatches(actor: AuthUser, query: Omit<InvoiceQuery, "page">, range: { lo: number; hi: number }): Promise<{ ids: string[]; notes: string[] }> {
  const base = await buildInvoiceWhereWithBranch(actor, { ...query, m: undefined, status: undefined });
  if (!base) return { ids: [], notes: [] };
  const rows = await db.invoice.findMany({
    where: { AND: [base, { origine: { not: "rh" } }, { montant: { gt: 0, lt: range.hi / 100 } }] },
    select: { id: true, tiers: true, numero: true, montant: true },
    take: 6000,
  });
  const groups = new Map<string, CumulPart[]>();
  for (const row of rows) {
    const key = row.tiers.trim().toUpperCase();
    const list = groups.get(key) ?? [];
    list.push({ id: row.id, numero: row.numero, cents: Math.round((decimalToNumber(row.montant) ?? 0) * 100) });
    groups.set(key, list);
  }
  const ids = new Set<string>();
  const notes: string[] = [];
  for (const [tiers, list] of groups) {
    if (list.length < 2 || list.length > 600) continue;
    for (const parts of findCombinations(list, range, 20 - notes.length)) {
      parts.forEach((part) => ids.add(part.id));
      notes.push(`${tiers} : ${parts.map((part) => `${part.numero || "sans n°"} (${formatDA(part.cents / 100)})`).join(" + ")}`);
    }
    if (notes.length >= 20) break;
  }
  return { ids: [...ids], notes };
}

/**
 * Dernier recours de la recherche par montant : débours et frais de gestion (BDG) mélangés, d'une ou de plusieurs factures et succursales
 * (un virement peut régler le débours d'une facture et les frais d'une autre). Lecture seule.
 */
async function partCombinationMatches(actor: AuthUser, query: Omit<InvoiceQuery, "page">, range: { lo: number; hi: number }): Promise<{ ids: string[]; notes: string[] }> {
  const base = await buildInvoiceWhereWithBranch(actor, { ...query, m: undefined, status: undefined });
  if (!base) return { ids: [], notes: [] };
  const rows = await db.invoice.findMany({
    where: { AND: [base, { origine: { not: "rh" } }, { OR: [{ debours: { gt: 0 } }, { frais: { gt: 0 } }] }] },
    select: { id: true, numero: true, tiers: true, categorie: true, succursale: true, libelle: true, debours: true, frais: true, dateFacture: true },
    take: 3000,
  });
  const parts: ComboPart[] = [];
  const numeros = new Map<string, string>();
  for (const row of rows) {
    numeros.set(row.id, row.numero);
    const branch = branchOf({ categorie: row.categorie, succursale: row.succursale, tiers: row.tiers, libelle: row.libelle });
    const date = row.dateFacture ? row.dateFacture.toISOString().slice(0, 10) : "";
    for (const kind of ["debours", "frais"] as const) {
      const cents = Math.round((decimalToNumber(row[kind]) ?? 0) * 100);
      if (cents > 0) parts.push({ key: `${row.id}:${kind}`, invoiceId: row.id, part: kind, cents, branch, tiers: row.tiers, date });
    }
  }
  const combos = findPartCombos(parts, Math.round((range.lo + range.hi) / 2), { tolerance: Math.max(50, Math.round((range.hi - range.lo) / 2)), maxSize: 4, limit: 6 });
  const ids = new Set<string>();
  const notes = combos.map((combo) => {
    combo.parts.forEach((part) => ids.add(part.invoiceId));
    return `${combo.parts.map((part) => `${numeros.get(part.invoiceId) || "sans n°"} (${part.part === "debours" ? "débours" : "frais"} ${formatDA(part.cents / 100)})`).join(" + ")}${combo.sameBranch ? "" : " — plusieurs succursales, à vérifier"}`;
  });
  return { ids: [...ids], notes };
}

/** Identifiants des factures CAAT / CAAR d'une succursale (nom tel que proposé dans le filtre). */
async function branchInvoiceIds(actor: AuthUser, label: string): Promise<string[] | null> {
  const visibility = visibilityWhere(actor);
  if (!visibility) return null;
  const rows = await db.invoice.findMany({
    where: { AND: [visibility, { categorie: { in: ["CAAT", "CAAR"] } }] },
    select: { id: true, categorie: true, succursale: true, tiers: true, libelle: true },
  });
  return rows.filter((row) => branchLabel(row) === label).map((row) => row.id);
}

/** Identifiants des factures fournisseurs visibles dont l'activité (explicite ou déduite, voir `activityOf`) est celle demandée. */
async function activityInvoiceIds(actor: AuthUser, activity: Activity): Promise<string[] | null> {
  const visibility = visibilityWhere(actor);
  if (!visibility) return null;
  const rows = await db.invoice.findMany({
    where: { AND: [visibility, { sens: "DEBIT" }] },
    select: { id: true, categorie: true, extra: true, nature: true, tiers: true, libelle: true },
  });
  const hints = await loadActivityHints();
  return rows.filter((row) => activityOf(row, hints) === activity).map((row) => row.id);
}

/** Comme `buildInvoiceWhere`, en résolvant aussi les filtres par succursale et par activité. */
export async function buildInvoiceWhereWithBranch(actor: AuthUser, query: Omit<InvoiceQuery, "page">): Promise<Prisma.InvoiceWhereInput | null> {
  let ids = query.succursale ? ((await branchInvoiceIds(actor, query.succursale)) ?? undefined) : undefined;
  if (query.activite) {
    const byActivity = (await activityInvoiceIds(actor, query.activite)) ?? [];
    const allowed = new Set(byActivity);
    ids = ids ? ids.filter((id) => allowed.has(id)) : byActivity;
  }
  const suppliers = query.sens === "DEBIT" && query.p ? await supplierValuesFor(actor, query.p) : undefined;
  return buildInvoiceWhere(actor, query, ids, suppliers);
}

/**
 * Valeurs brutes de `tiers` (visibles par l'utilisateur) qui forment le même fournisseur que `wanted` :
 * même regroupement que la barre de classement (espaces et casse ignorés), pour que compteurs et liste concordent.
 */
async function supplierValuesFor(actor: AuthUser, wanted: string): Promise<string[] | undefined> {
  const visibility = visibilityWhere(actor);
  if (!visibility) return undefined;
  const rows = await db.invoice.groupBy({ by: ["tiers"], where: { AND: [visibility, { sens: "DEBIT" }, { origine: { not: "rh" } }] } });
  return rows.map((row) => row.tiers).filter((tiers) => matchesSupplier(tiers, wanted));
}

/** Filtre complet d'une recherche de factures (visibilité + filtres de la liste) ; null si aucun accès. */
export function buildInvoiceWhere(actor: AuthUser, query: Omit<InvoiceQuery, "page">, branchIds?: string[], supplierValues?: readonly string[]): Prisma.InvoiceWhereInput | null {
  const visibility = visibilityWhere(actor);
  if (!visibility) return null;
  if (query.sens && !visibleSens(actor).includes(query.sens)) return null;
  return {
    AND: [
      visibility,
      query.sens ? { sens: query.sens } : {},
      query.status ? { status: query.status } : {},
      query.annee ? { annee: query.annee } : {},
      query.categorie ? { categorie: query.categorie } : {},
      query.fam && query.sens === "DEBIT" ? familyWhere(query.fam) : {},
      branchIds ? { id: { in: branchIds } } : {},
      ...amountFieldConditions(query.m),
      query.d ? { dateOperation: fromIsoDate(query.d) } : {},
      ...classificationConditions(query, PARTNER_GROUPS, supplierValues),
      query.q
        ? {
            OR: [
              ...amountConditions(query.q),
              { tiers: { contains: query.q, mode: "insensitive" } },
              { numero: { contains: query.q, mode: "insensitive" } },
              { libelle: { contains: query.q, mode: "insensitive" } },
              { categorie: { contains: query.q, mode: "insensitive" } },
              { succursale: { contains: query.q, mode: "insensitive" } },
            ],
          }
        : {},
    ],
  };
}

/** Ordre de la liste : par défaut date de création dans l'application, du plus récent au plus ancien ; ou par date de facture, dans un sens ou l'autre. */
export function invoiceOrderBy(tri: InvoiceQuery["tri"]): Prisma.InvoiceOrderByWithRelationInput[] {
  if (tri === "creation-ancien") return [{ createdAt: "asc" }, { dateFacture: { sort: "asc", nulls: "last" } }, { id: "asc" }];
  if (tri !== "recent" && tri !== "ancien") return [{ createdAt: "desc" }, { dateFacture: { sort: "desc", nulls: "last" } }, { id: "desc" }];
  const dir = tri === "ancien" ? "asc" : "desc";
  return [{ dateFacture: { sort: dir, nulls: "last" } }, { dateOperation: { sort: dir, nulls: "last" } }, { createdAt: dir }, { id: dir }];
}

/** Facture partenaire à imprimer en récapitulatif (copie établie depuis le suivi), si l'utilisateur a le droit de la voir. */
export async function getInvoiceForRecap(actor: AuthUser, id: string): Promise<ActionResult<InvoiceDTO>> {
  try {
    const row = await db.invoice.findUnique({ where: { id } });
    if (!row || row.origine === "rh" || row.sens !== "CREDIT") return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, row, "VIEW")) return fail(NO_ACCESS, "FORBIDDEN");
    return ok(toInvoiceDTO(row));
  } catch (error) {
    console.error("[invoices] récapitulatif impossible :", error);
    return fail("Le récapitulatif n'a pas pu être préparé.", "DATABASE");
  }
}

/** Nombre de factures fournisseurs (et de celles à régler) par famille, pour les onglets de la liste. */
export async function familyCounts(actor: AuthUser, query: InvoiceQuery): Promise<Record<SupplierFamily, { total: number; aRegler: number }> | null> {
  const base = await buildInvoiceWhereWithBranch(actor, { ...query, sens: "DEBIT", fam: undefined, p: undefined, mois: undefined, status: undefined, d: undefined, m: undefined });
  if (!base) return null;
  const where: Prisma.InvoiceWhereInput = { AND: [base, { origine: { not: "rh" } }, { status: { not: "ANNULE" } }] };
  try {
    const entries = await Promise.all(
      SUPPLIER_FAMILIES.map(async (family) => {
        const [total, aRegler] = await Promise.all([db.invoice.count({ where: { AND: [where, familyWhere(family)] } }), db.invoice.count({ where: { AND: [where, familyWhere(family), { status: "EN_ATTENTE" }] } })]);
        return [family, { total, aRegler }] as const;
      }),
    );
    return Object.fromEntries(entries) as Record<SupplierFamily, { total: number; aRegler: number }>;
  } catch (error) {
    console.error("[invoices] familles indisponibles :", error);
    return null;
  }
}

/** Id de la facture émise (imprimable) correspondant à chaque ligne, pour les utilisateurs ayant accès à la facturation. */
async function printableIds(actor: AuthUser, rows: ReadonlyArray<{ id: string; legacyId: string }>): Promise<Record<string, string>> {
  if (!can(actor, "FACT", "VIEW") || rows.length === 0) return {};
  const issued = await db.issuedInvoice.findMany({ where: { invoiceLegacyId: { in: rows.map((row) => row.legacyId) } }, select: { id: true, invoiceLegacyId: true } });
  const byLegacy = new Map(issued.flatMap((doc) => (doc.invoiceLegacyId ? [[doc.invoiceLegacyId, doc.id] as const] : [])));
  return Object.fromEntries(rows.flatMap((row) => (byLegacy.has(row.legacyId) ? [[row.id, byLegacy.get(row.legacyId) as string] as const] : [])));
}

/** Id de la facture imprimable liée à une facture du suivi (null s'il n'y en a pas). */
export async function printableIdFor(actor: AuthUser, invoice: { id: string; legacyId: string }): Promise<string | null> {
  return (await printableIds(actor, [invoice]))[invoice.id] ?? null;
}

/**
 * Recherche paginée des factures, limitée à ce que l'utilisateur a le droit de voir.
 * La recherche libre porte sur le tiers, le numéro, le libellé et la catégorie.
 */
export async function listInvoices(actor: AuthUser, query: InvoiceQuery): Promise<ActionResult<InvoiceListResult>> {
  let where = await buildInvoiceWhereWithBranch(actor, query);
  if (!where) return fail(NO_ACCESS, "FORBIDDEN");

  try {
    // Les totaux mensuels « Charges de personnel » appartiennent à l'onglet RH : jamais dans la liste.
    where = { AND: [where, { origine: { not: "rh" } }] };
    let cumul: string[] | null = null;
    const range = query.m ? centsRange(query.m) : null;
    if (range && (await db.invoice.count({ where })) === 0) {
      // 1) Virement du relevé déjà rapproché à plusieurs factures, au montant demandé (fiable) ; 2) à défaut, combinaisons du même tiers.
      const exact = await cumulForAmount(range, query.d);
      const exactInvoices = exact.legacyIds.length ? await db.invoice.findMany({ where: { AND: [{ legacyId: { in: exact.legacyIds } }, (await buildInvoiceWhereWithBranch(actor, { ...query, m: undefined, status: undefined, d: undefined })) ?? { id: "__aucun__" }] }, select: { id: true } }) : [];
      let matches = exactInvoices.length ? { ids: exactInvoices.map((row) => row.id), notes: exact.notes } : await cumulatedMatches(actor, query, range);
      if (matches.ids.length === 0) matches = await partCombinationMatches(actor, query, range);
      if (matches.ids.length > 0) {
        where = { id: { in: matches.ids } };
        cumul = matches.notes;
      }
    }
    const [total, sum, rows] = await Promise.all([
      db.invoice.count({ where }),
      db.invoice.aggregate({ where, _sum: { montant: true } }),
      db.invoice.findMany({
        where,
        orderBy: invoiceOrderBy(query.tri),
        skip: (query.page - 1) * pageSizeOf(query.n),
        take: pageSizeOf(query.n),
      }),
    ]);
    const hints = await activityHintsFor(rows);
    const printable = await printableIds(actor, rows);
    const cumulInfos = await cumulForInvoices(rows.filter((row) => row.status === "REGLE").map((row) => row.legacyId));
    const cumulPaid = Object.fromEntries(rows.flatMap((row) => { const info = cumulInfos.get(row.legacyId); return info ? [[row.id, { date: info.date, montant: info.montant, nb: info.parts.length }] as const] : []; }));
    const lots = await lotsOfInvoices(rows);
    const badges = await listAvoirBadges(actor, rows.map((row) => row.legacyId));
    const avoirs = Object.fromEntries(rows.flatMap((row) => { const info = badges.success ? badges.data[row.legacyId] : undefined; return info ? [[row.id, info] as const] : []; }));
    return ok({
      items: rows.map((row) => toInvoiceDTO(row, hints)),
      printable,
      total,
      page: query.page,
      pageSize: pageSizeOf(query.n),
      pageCount: Math.max(1, Math.ceil(total / pageSizeOf(query.n))),
      sumMontant: decimalToNumber(sum._sum.montant) ?? 0,
      cumul,
      cumulPaid,
      lots,
      avoirs,
      canEdit: { CREDIT: can(actor, "FCLI", "EDIT"), DEBIT: can(actor, "FFOUR", "EDIT") },
    });
  } catch (error) {
    console.error("[invoices] recherche impossible :", error);
    return fail("Les factures n'ont pas pu être chargées.", "DATABASE");
  }
}

/** Années, catégories et sens disponibles pour les filtres de la liste. */
export async function getInvoiceFilterOptions(actor: AuthUser): Promise<ActionResult<InvoiceFilterOptions>> {
  const visibility = visibilityWhere(actor);
  if (!visibility) return fail(NO_ACCESS, "FORBIDDEN");
  try {
    // `groupBy` et non `distinct` : Prisma applique `distinct` après avoir reçu toutes les lignes, ce qui transférait la table entière à chaque page.
    const [years, categories, branchRows] = await Promise.all([
      db.invoice.groupBy({ by: ["annee"], where: { ...visibility, annee: { not: null } }, orderBy: { annee: "desc" } }),
      db.invoice.groupBy({ by: ["categorie"], where: { ...visibility, categorie: { not: "" }, origine: { not: "rh" } }, orderBy: { categorie: "asc" } }),
      db.invoice.findMany({ where: { ...visibility, categorie: { in: ["CAAT", "CAAR"] } }, select: { categorie: true, succursale: true, tiers: true, libelle: true } }),
    ]);
    return ok({
      years: years.flatMap((row) => (row.annee === null ? [] : [row.annee])),
      categories: categories.map((row) => row.categorie),
      branches: [...new Set(branchRows.map((row) => branchLabel(row)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")),
      sens: visibleSens(actor),
    });
  } catch (error) {
    console.error("[invoices] filtres impossibles :", error);
    return fail("Les filtres n'ont pas pu être chargés.", "DATABASE");
  }
}

/** Détail d'une facture (contrôle de visibilité inclus). */
export async function getInvoice(actor: AuthUser, id: string): Promise<ActionResult<{ invoice: InvoiceDTO; canEdit: boolean }>> {
  try {
    const row = await db.invoice.findUnique({ where: { id } });
    if (!row) return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, row, "VIEW")) return fail("Vous n'avez pas accès à cette facture.", "FORBIDDEN");
    return ok({ invoice: toInvoiceDTO(row, await activityHintsFor([row])), canEdit: canOnInvoice(actor, row, "EDIT") });
  } catch (error) {
    console.error("[invoices] lecture impossible :", error);
    return fail("La facture n'a pas pu être chargée.", "DATABASE");
  }
}

function toWriteData(input: InvoiceInput): Omit<Prisma.InvoiceUncheckedCreateInput, "legacyId"> {
  return {
    sens: input.sens,
    status: input.status,
    categorie: input.categorie,
    tiers: input.tiers,
    numero: input.numero,
    libelle: input.libelle,
    montant: input.montant,
    dateFacture: fromIsoDate(input.dateFacture),
    dateOperation: fromIsoDate(input.dateOperation),
    annee: invoiceYear(input.dateFacture, input.dateOperation),
    mode: input.mode,
    cheque: input.cheque,
    banque: input.banque,
    nature: input.nature,
    succursale: input.succursale,
    periode: input.periode,
    classe: input.sens === "CREDIT" ? 7 : 6,
    payroll: isPayrollInvoice(input.categorie, input.nature),
  };
}

/** Crée une facture ; refuse un doublon (même sens, tiers, numéro et catégorie). */
export async function createInvoice(actor: AuthUser, input: InvoiceInput): Promise<ActionResult<InvoiceDTO>> {
  const guard = requireAccess(actor, moduleForSens(input.sens), "EDIT");
  if (!guard.success) return guard;
  const data = toWriteData(input);
  if (data.payroll) {
    // Salaires, CNAS, G50, IRG, frais de mission : enregistrés directement dans l'onglet RH.
    const hr = await recordPayrollInHr(actor, { ...input });
    if (!hr.success) return hr;
    const aggregate = await db.invoice.findFirst({ where: { origine: "rh" }, orderBy: { updatedAt: "desc" } });
    if (!aggregate) return fail("L'écriture RH est enregistrée, mais son total n'a pas pu être relu.", "DATABASE");
    return ok(toInvoiceDTO(aggregate));
  }
  try {
    if (input.numero) {
      const duplicate = await db.invoice.findFirst({
        where: {
          sens: input.sens,
          numero: { equals: input.numero, mode: "insensitive" },
          tiers: { equals: input.tiers, mode: "insensitive" },
          categorie: input.categorie,
          status: { not: "ANNULE" },
        },
        select: { id: true },
      });
      if (duplicate) return fail(`La facture ${input.numero} existe déjà pour ${input.tiers}.`, "CONFLICT");
    }
    if (input.sens === "DEBIT" && input.numero) {
      // Verrou : même prestataire, même numéro et même montant qu'une facture déjà réglée ou demandée.
      const blocked = await checkTwins([{ tiers: input.tiers, numero: input.numero, montant: input.montant }]);
      if (blocked) return fail(blocked, "CONFLICT");
    }
    const single = await checkSingleAdvance(input);
    if (!single.success) return single;
    // Facture d'un opérateur télécom : mois payés (et type de ligne pour Algérie Télécom) obligatoires.
    const telecomProblem = input.sens === "DEBIT" ? telecomInputProblem(input.tiers, input.telecom, true) : null;
    if (telecomProblem) return fail(telecomProblem, "VALIDATION");
    const withActivity = input.sens === "DEBIT" && input.activite ? extraWithActivity({}, input.activite) : {};
    const extra = input.sens === "DEBIT" ? { extra: extraWithTelecom(withActivity, input.tiers, input.telecom) } : {};
    const row = await db.invoice.create({
      data: { ...data, ...extra, legacyId: `n-${crypto.randomUUID()}`, origine: "saisie", createdById: actor.id, updatedById: actor.id },
    });
    const dto = toInvoiceDTO(row);
    await logAction(actor, "Ajout facture", `${describe(dto)}${dto.activite ? ` – activité ${ACTIVITY_LABELS[dto.activite]}` : ""}`);
    // Une facture fournisseur génère tout de suite sa demande de paiement.
    await autoRequestForInvoice(actor, row.id);
    return ok(dto);
  } catch (error) {
    console.error("[invoices] création impossible :", error);
    return fail("La facture n'a pas pu être enregistrée.", "DATABASE");
  }
}

/**
 * Écriture protégée contre les modifications simultanées : la facture n'est mise à jour que si personne ne l'a modifiée
 * depuis sa lecture (comparaison de `updatedAt`). Renvoie `null` si quelqu'un est passé entre-temps.
 */
async function guardedUpdate(current: { id: string; updatedAt: Date }, data: Prisma.InvoiceUncheckedUpdateManyInput): Promise<Awaited<ReturnType<typeof db.invoice.findUnique>> | null> {
  const result = await db.invoice.updateMany({ where: { id: current.id, updatedAt: current.updatedAt }, data });
  if (result.count === 0) return null;
  return db.invoice.findUnique({ where: { id: current.id } });
}

const CONCURRENT_MESSAGE = "Cette facture vient d'être modifiée par une autre personne. Rechargez la page puis recommencez.";


/** État d'une facture tel qu'il est gardé dans le journal (avant / après). */
function snapshot(row: { status: string; montant: { toNumber(): number }; debours: { toNumber(): number } | null; frais: { toNumber(): number } | null; dateOperation: Date | null; tiers: string; numero: string }): Record<string, string | number | boolean | null> {
  return {
    état: row.status,
    montant: row.montant.toNumber(),
    débours: row.debours ? row.debours.toNumber() : null,
    frais: row.frais ? row.frais.toNumber() : null,
    "date de règlement": row.dateOperation ? row.dateOperation.toISOString().slice(0, 10) : null,
    tiers: row.tiers,
    numéro: row.numero,
  };
}

/** Activité d'une facture fournisseur pour le journal (vide pour une facture partenaire). */
function activitySnapshot(row: Pick<Invoice, "sens" | "categorie" | "extra" | "nature" | "tiers" | "libelle">): Record<string, string> {
  if (row.sens !== "DEBIT") return {};
  const activity: Activity = activityOf(row);
  return { activité: ACTIVITY_LABELS[activity] };
}

/**
 * Report la nouvelle date de facture sur la facture établie (celle qui s'imprime) quand la date est changée au suivi.
 * Ne touche ni aux montants ni aux numéros.
 */
async function syncIssuedDate(before: Invoice, after: Invoice): Promise<void> {
  const same = (before.dateFacture?.getTime() ?? null) === (after.dateFacture?.getTime() ?? null);
  if (same || !after.dateFacture) return;
  const doc = await db.issuedInvoice.findFirst({ where: { invoiceLegacyId: after.legacyId } });
  if (!doc) return;
  const payload = typeof doc.payload === "object" && doc.payload !== null && !Array.isArray(doc.payload) ? (doc.payload as Record<string, Prisma.InputJsonValue>) : {};
  await db.issuedInvoice.update({
    where: { id: doc.id },
    data: { date: after.dateFacture, payload: { ...payload, date: after.dateFacture.toISOString().slice(0, 10) } },
  });
}

/** Modifie une facture existante. Changer de sens demande le droit de modification des deux côtés. */
export async function updateInvoice(actor: AuthUser, id: string, input: InvoiceInput): Promise<ActionResult<InvoiceDTO>> {
  try {
    const current = await db.invoice.findUnique({ where: { id } });
    if (!current) return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, current, "EDIT")) return fail("Vous ne pouvez pas modifier cette facture.", "FORBIDDEN");
    const guard = requireAccess(actor, moduleForSens(input.sens), "EDIT");
    if (!guard.success) return guard;
    const data = toWriteData(input);
    if (data.payroll && !can(actor, "RH", "EDIT")) return fail("Les lignes de paie sont réservées à l'accès RH.", "FORBIDDEN");
    const single = await checkSingleAdvance(input, id);
    if (!single.success) return single;
    // L'activité est fusionnée avec l'extra existant : les autres clés (paiements partiels, groupes…) sont conservées.
    // On n'écrit pas une activité simplement déduite (elle resterait figée si la catégorie change) : seulement un choix explicite ou différent.
    const deduced = activityOf({ categorie: input.categorie, nature: input.nature, tiers: input.tiers, libelle: input.libelle }, await loadActivityHints());
    const toStore = input.sens === "DEBIT" && input.activite ? activityToStore(input.activite, explicitActivityOf(current.extra) !== null, deduced) : null;
    let extra: { extra?: Prisma.InputJsonObject } = toStore ? { extra: extraWithActivity(current.extra, toStore) } : {};
    let split: { montant: number; debours: number; frais: number } | null = null;
    // Facture BDG scindée (débours + frais de gestion) : débours TTC et nombre de dossiers saisis à part, frais = dossiers × 800 DA HT + TVA, total recalculé.
    if (input.debours !== undefined && input.dossiers !== undefined && (current.debours !== null || current.frais !== null)) {
      const amounts = bdgSplitAmounts(input.debours, input.dossiers);
      const problem = bdgSplitProblem(amounts);
      if (problem) return fail(problem, "VALIDATION");
      split = { montant: amounts.total, debours: amounts.deboursTTC, frais: amounts.fraisTTC };
      const base = extra.extra ?? (current.extra && typeof current.extra === "object" && !Array.isArray(current.extra) ? (current.extra as Prisma.InputJsonObject) : {});
      extra = { extra: { ...base, deboursHT: amounts.deboursHT, fraisHT: amounts.fraisHT, fraisNb: amounts.dossiers } };
    }
    // Mois payés et type de ligne d'un opérateur télécom : fusionnés avec l'extra existant (rien n'est perdu).
    const telecomProblem = input.sens === "DEBIT" ? telecomInputProblem(input.tiers, input.telecom, false) : null;
    if (telecomProblem) return fail(telecomProblem, "VALIDATION");
    if (input.sens === "DEBIT" && input.telecom?.periode) {
      const base = extra.extra ?? (current.extra && typeof current.extra === "object" && !Array.isArray(current.extra) ? (current.extra as Prisma.InputJsonObject) : {});
      extra = { extra: extraWithTelecom(base, input.tiers, input.telecom) };
    }
    const row = await guardedUpdate(current, { ...data, ...(split ?? {}), ...extra, classe: current.classe ?? data.classe, updatedById: actor.id });
    if (!row) return fail(CONCURRENT_MESSAGE, "CONFLICT");
    await syncIssuedDate(current, row);
    const dto = toInvoiceDTO(row);
    await logAction(actor, "Modification facture", describe(dto), false, { entity: "Invoice", entityId: row.legacyId, avant: { ...snapshot(current), ...activitySnapshot(current) }, apres: { ...snapshot(row), ...activitySnapshot(row) } });
    // Le montant corrigé est reporté sur la demande de paiement et sur la demande de facture prestataire.
    if (row.sens === "DEBIT" && !row.montant.equals(current.montant)) {
      const changes = await syncRequestsAmount(actor, row);
      await fpSyncAmount(actor, row.legacyId, dto.montant);
      // La correction se répercute sur l'état des virements lié ; les administrateurs en sont alertés.
      for (const change of changes) {
        const transfer = await syncTransferAmount(actor, change);
        if (!transfer.ref && !change.sent) continue;
        const lignes = [
          `Facture ${current.numero || "sans numéro"} – ${current.tiers} : ${formatDA(decimalToNumber(current.montant))} → ${formatDA(dto.montant)} (modifiée par ${actor.name}).`,
          `Demande de paiement ${change.ref} corrigée : ${formatDA(change.before)} → ${formatDA(change.after)}.`,
          transfer.manual
            ? `État de virement ${transfer.ref || change.sent} : la ligne n'a pas pu être corrigée automatiquement, à vérifier à la main.`
            : `État de virement ${transfer.ref} corrigé automatiquement${transfer.wasValidated ? " : il était validé, il repasse en attente et doit être revalidé puis renvoyé à la banque" : ""}.`,
        ];
        await notifyAdmins({ titre: "Facture fournisseur corrigée après virement", lignes, par: actor.name });
      }
    }
    return ok(dto);
  } catch (error) {
    console.error("[invoices] modification impossible :", error);
    return fail("La facture n'a pas pu être modifiée.", "DATABASE");
  }
}

/** Marque une facture comme réglée à la date, par le mode et avec la référence indiqués. */
export async function markInvoicePaid(actor: AuthUser, input: MarkPaidInput): Promise<ActionResult<InvoiceDTO>> {
  try {
    const current = await db.invoice.findUnique({ where: { id: input.id } });
    if (!current) return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, current, "EDIT")) return fail("Vous ne pouvez pas régler cette facture.", "FORBIDDEN");
    if (current.status === "ANNULE") return fail("Une facture annulée ne peut pas être réglée.", "CONFLICT");
    const tooEarly = await checkPaymentDate(jsonList(current.paymentRefs), input.date);
    if (tooEarly) return fail(tooEarly, "VALIDATION");
    const row = await guardedUpdate(current, {
      status: "REGLE",
      dateOperation: fromIsoDate(input.date),
      mode: input.mode,
      cheque: input.reference,
      banque: input.banque || current.banque,
      updatedById: actor.id,
    });
    if (!row) return fail(CONCURRENT_MESSAGE, "CONFLICT");
    const dto = toInvoiceDTO(row);
    await logAction(actor, "Règlement facture", `${describe(dto)} – ${MODE_LABELS[input.mode]} du ${input.date}`, false, { entity: "Invoice", entityId: row.legacyId, avant: snapshot(current), apres: snapshot(row) });
    return ok(dto);
  } catch (error) {
    console.error("[invoices] règlement impossible :", error);
    return fail("Le règlement n'a pas pu être enregistré.", "DATABASE");
  }
}

/** Remet une facture en attente ou l'annule. */
export async function setInvoiceStatus(actor: AuthUser, input: SetStatusInput): Promise<ActionResult<InvoiceDTO>> {
  try {
    const current = await db.invoice.findUnique({ where: { id: input.id } });
    if (!current) return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, current, "EDIT")) return fail("Vous ne pouvez pas modifier cette facture.", "FORBIDDEN");
    // Remise en attente : le geste commercial éventuel est retiré (la créance redevient due).
    const { geste: _geste, ...withoutGesture } = (current.extra && typeof current.extra === "object" && !Array.isArray(current.extra) ? current.extra : {}) as Record<string, Prisma.InputJsonValue>;
    const extraPatch = input.status === "EN_ATTENTE" && _geste !== undefined ? { extra: withoutGesture as Prisma.InputJsonObject } : {};
    const row = await guardedUpdate(current, { status: input.status, ...extraPatch, updatedById: actor.id });
    if (!row) return fail(CONCURRENT_MESSAGE, "CONFLICT");
    const dto = toInvoiceDTO(row);
    await logAction(actor, `Facture passée « ${STATUS_LABELS[input.status]} »`, describe(dto), false, { entity: "Invoice", entityId: row.legacyId, avant: snapshot(current), apres: snapshot(row) });
    return ok(dto);
  } catch (error) {
    console.error("[invoices] changement d'état impossible :", error);
    return fail("L'état n'a pas pu être modifié.", "DATABASE");
  }
}

/**
 * Geste commercial : classe une facture partenaire en attente comme abandonnée (créance annulée, hors des créances).
 * La facture passe « Annulé » ; le motif, l'auteur et la date sont gardés sur la facture et dans le journal.
 */
export async function markCommercialGesture(actor: AuthUser, input: GestureInput): Promise<ActionResult<InvoiceDTO>> {
  try {
    const current = await db.invoice.findUnique({ where: { id: input.id } });
    if (!current) return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, current, "EDIT")) return fail("Vous ne pouvez pas modifier cette facture.", "FORBIDDEN");
    if (current.sens !== "CREDIT") return fail("Le geste commercial concerne les factures partenaires.", "VALIDATION");
    if (current.status !== "EN_ATTENTE") return fail("Seule une facture en attente peut devenir un geste commercial.", "CONFLICT");
    const base = current.extra && typeof current.extra === "object" && !Array.isArray(current.extra) ? (current.extra as Record<string, Prisma.InputJsonValue>) : {};
    const extra = { ...base, geste: { motif: input.motif, par: actor.name, le: new Date().toISOString() } } as Prisma.InputJsonObject;
    const row = await guardedUpdate(current, { status: "ANNULE", extra, updatedById: actor.id });
    if (!row) return fail(CONCURRENT_MESSAGE, "CONFLICT");
    const dto = toInvoiceDTO(row);
    await logAction(actor, "Facture classée « geste commercial » (créance annulée)", `${describe(dto)} – ${input.motif}`, false, { entity: "Invoice", entityId: row.legacyId, avant: snapshot(current), apres: snapshot(row) });
    return ok(dto);
  } catch (error) {
    console.error("[invoices] geste commercial impossible :", error);
    return fail("Le geste commercial n'a pas pu être enregistré.", "DATABASE");
  }
}

/** Vrai si la facture établie liée à cette ligne du suivi a un avoir actif. */
async function hasActiveAvoir(invoiceLegacyId: string): Promise<boolean> {
  const doc = await db.issuedInvoice.findFirst({ where: { invoiceLegacyId }, select: { id: true } });
  if (!doc) return false;
  const avoirs = await db.issuedInvoice.findMany({ where: { payload: { path: ["kind"], equals: "avoir" } }, select: { payload: true } });
  return avoirs.some((row) => {
    const avoir = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? (row.payload as Record<string, unknown>).avoir : null;
    const data = avoir && typeof avoir === "object" ? (avoir as Record<string, unknown>) : {};
    return data.origineId === doc.id && data.statut !== "annule";
  });
}

/**
 * Quand une ligne du suivi est supprimée, la facture établie qui s'y rattache disparaît aussi (sinon son numéro reste
 * dans « Établir une facture » comme une facture fantôme) et la production CAAR liée redevient « à facturer ».
 */
async function dropIssuedDocument(invoiceLegacyId: string): Promise<void> {
  const docs = await db.issuedInvoice.findMany({ where: { invoiceLegacyId }, select: { id: true } });
  if (docs.length === 0) return;
  await db.issuedInvoice.deleteMany({ where: { invoiceLegacyId } });
  const productions = await db.caarProduction.findMany({ select: { id: true, payload: true } });
  for (const production of productions) {
    const payload = production.payload && typeof production.payload === "object" && !Array.isArray(production.payload) ? (production.payload as Record<string, Prisma.InputJsonValue>) : {};
    if (payload.factureId !== invoiceLegacyId) continue;
    const { factureId: _a, factureNum: _b, factureTTC: _c, factureDate: _d, ...rest } = payload;
    await db.caarProduction.update({ where: { id: production.id }, data: { payload: rest, status: "controle" } });
  }
}

/**
 * Supprime une facture. Refusé si elle est réglée (la remettre d'abord en attente ou l'annuler) :
 * le journal garde la trace de la suppression.
 */
export async function deleteInvoice(actor: AuthUser, id: string): Promise<ActionResult<{ id: string }>> {
  try {
    const current = await db.invoice.findUnique({ where: { id } });
    if (!current) return fail("Facture introuvable.", "NOT_FOUND");
    if (!canOnInvoice(actor, current, "EDIT")) return fail("Vous ne pouvez pas supprimer cette facture.", "FORBIDDEN");
    if (current.status === "REGLE") return fail("Cette facture est réglée : remettez-la d'abord en attente avant de la supprimer.", "CONFLICT");
    const dto = toInvoiceDTO(current);
    if (current.sens === "CREDIT" && (await hasActiveAvoir(current.legacyId))) return fail("Cette facture a un avoir actif : annulez-le d'abord (onglet Factures d'avoir).", "CONFLICT");
    await db.invoice.delete({ where: { id } });
    if (current.sens === "CREDIT") await dropIssuedDocument(current.legacyId);
    await logAction(actor, "Suppression facture", describe(dto), false, { entity: "Invoice", entityId: current.legacyId, avant: snapshotOf(current), apres: {} });
    // La demande de paiement et la demande de facture prestataire liées suivent la suppression.
    if (current.sens === "DEBIT") {
      await detachDeletedInvoice(actor, current);
      await fpInvoiceDeleted(actor, current.legacyId);
    }
    return ok({ id });
  } catch (error) {
    console.error("[invoices] suppression impossible :", error);
    return fail("La facture n'a pas pu être supprimée.", "DATABASE");
  }
}
