import { refYear, requestLegacyId, requestRef } from "@/features/payment-requests/lib/request-ref";
import { db } from "@/lib/db";
import { jsonArrayHas, jsonList } from "@/lib/json-list";
import { readWorkbook } from "@/lib/spreadsheet";
import type { Prisma, PaymentRequest } from "@/generated/prisma/client";
import { can, requireAccess, requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { remaining, toPayable } from "@/features/invoices/services/invoice-balance";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction, snapshotOf } from "@/features/journal/services/journal-service";
import type { DpCreateInput, DpLinkInput, DpPrintListInput, DpQuery, DpUpdateInput } from "@/features/payment-requests/schemas";
import { nextAvoirRecord, readAvoirRetenue } from "@/features/payment-requests/lib/avoir-retenue";
import { readRetenue, retenueTotal } from "@/features/payment-requests/lib/retenue";
import { beneficiaryKey, parseRequestWorkbook, productFromCategory } from "@/features/payment-requests/services/dp-import-parser";
import { checkTwins, settledInvoiceMessage } from "@/features/payment-requests/services/twin-check";
import type { DpImportPlan, DpInvoiceOption, DpPaymentState, DpPrintableDTO, DpProduct, ImportedRequest, PaymentRequestDTO } from "@/features/payment-requests/types";
import { getRefundCompanies } from "@/features/refunds/services/refund-service";
import { AT_LINES, natureWithMonths, operatorOf, readDpMonths } from "@/features/telecom/lib/telecom";
import { DIRECTION_GENERALE, EMPLOYEES_COMPANY, normalizeCompany, readRefund, requestDate, refundNature, refundStatus, type RefundInfo } from "@/features/refunds/lib/refunds";
import { fail, ok, type ActionResult, type Paginated } from "@/types";
import { round2 } from "@/utils/amounts";
import { fromIsoDate, toIsoDate, todayIso } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";
import { sameBeneficiary, upperPlain } from "@/utils/text";

const PAGE_SIZE = 50;

/** Fichier envoyé par le navigateur. */
export interface DpFile {
  name: string;
  bytes: Uint8Array;
}

export { requestRef, requestLegacyId, refYear };

const invoiceNumberKey = (value: string): string => upperPlain(value).replace(/[^A-Z0-9]/g, "").replace(/^(FACTURE|FACT|FAC|N)+/, "");

function extraObject(extra: Prisma.JsonValue): Record<string, unknown> {
  return extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>) : {};
}

function storedFactures(extra: Prisma.JsonValue): Array<{ n: string; d: string }> {
  const value = extraObject(extra).factures;
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => (item && typeof item === "object" && "n" in item ? [{ n: String((item as { n: unknown }).n ?? ""), d: String((item as { d?: unknown }).d ?? "") }] : []));
}

function transferSent(extra: Prisma.JsonValue): string | null {
  const value = extraObject(extra).virEnvoi;
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "fichier" in value) return String((value as { fichier: unknown }).fichier);
  return value ? "oui" : null;
}

/** Produit d'une facture fournisseur (règle de l'ancienne version). */
function productOfInvoice(categorie: string, nature: string): DpProduct {
  const text = upperPlain(`${categorie} ${nature}`);
  if (/BDG/.test(text)) return "BDG";
  if (/TPA|TIERS PAYANT/.test(text)) return "Tiers payant";
  if (/ASSIST/.test(text)) return "Assistance routière";
  return "Autre";
}

export type InvoiceLite = { id: string; legacyId: string; numero: string; tiers: string; montant: Prisma.Decimal; status: string; dateOperation: Date | null; sens: string };

/** Factures reliées : par identifiant si la demande en a, sinon par n° de facture et bénéficiaire. */
export function linkedInvoices(request: PaymentRequest, byLegacy: Map<string, InvoiceLite>, debitByNumber: Map<string, InvoiceLite[]>): InvoiceLite[] {
  const invoiceIds = jsonList(request.invoiceIds);
  if (invoiceIds.length) return invoiceIds.flatMap((id) => (byLegacy.get(id) ? [byLegacy.get(id) as InvoiceLite] : []));
  const out: InvoiceLite[] = [];
  for (const facture of storedFactures(request.extra)) {
    const key = invoiceNumberKey(facture.n);
    if (key.length < 3) continue;
    const candidates = (debitByNumber.get(key) ?? []).filter(
      (invoice) => sameBeneficiary(invoice.tiers, request.beneficiaire) || Math.abs(decimalToNumber(invoice.montant) - decimalToNumber(request.montant)) < 1,
    );
    const best = candidates.find((invoice) => Math.abs(decimalToNumber(invoice.montant) - decimalToNumber(request.montant)) < 1) ?? candidates[0];
    if (best) out.push(best);
  }
  return out;
}

function paymentState(invoices: InvoiceLite[]): PaymentRequestDTO["payment"] {
  const list = invoices.map((invoice) => ({ id: invoice.id, label: invoice.numero || "sans n°", status: invoice.status }));
  if (invoices.length === 0) return { state: "non_reliee", label: "Non reliée", invoices: list };
  const paid = invoices.filter((invoice) => invoice.status === "REGLE");
  let state: DpPaymentState = "non_payee";
  let label = "Non payée";
  if (paid.length === invoices.length) {
    state = "payee";
    const date = toIsoDate(paid[0]?.dateOperation ?? null);
    label = `Payée${date ? ` le ${formatDate(date)}` : ""}`;
  } else if (paid.length) {
    state = "partielle";
    label = "Partiellement payée";
  }
  return { state, label, invoices: list };
}

export async function invoiceMaps(requests: PaymentRequest[]): Promise<{ byLegacy: Map<string, InvoiceLite>; debitByNumber: Map<string, InvoiceLite[]> }> {
  const ids = [...new Set(requests.flatMap((request) => jsonList(request.invoiceIds)))];
  const select = { id: true, legacyId: true, numero: true, tiers: true, montant: true, status: true, dateOperation: true, sens: true } as const;
  const byIds = ids.length ? await db.invoice.findMany({ where: { legacyId: { in: ids } }, select }) : [];
  const numbers = requests.filter((request) => jsonList(request.invoiceIds).length === 0).flatMap((request) => storedFactures(request.extra).map((facture) => facture.n));
  const byNumbers = numbers.length
    ? await db.invoice.findMany({ where: { sens: "DEBIT", numero: { not: "" }, OR: numbers.slice(0, 200).map((n) => ({ numero: { contains: n.replace(/^(FACTURE|FACT|FAC)\s*N?°?\s*/i, "").slice(-6), mode: "insensitive" as const } })) }, select })
    : [];
  const debitByNumber = new Map<string, InvoiceLite[]>();
  for (const invoice of byNumbers) {
    const key = invoiceNumberKey(invoice.numero);
    debitByNumber.set(key, [...(debitByNumber.get(key) ?? []), invoice]);
  }
  return { byLegacy: new Map(byIds.map((invoice) => [invoice.legacyId, invoice])), debitByNumber };
}

function toDTO(request: PaymentRequest, invoices: InvoiceLite[]): PaymentRequestDTO {
  const created = extraObject(request.extra).cree;
  const createdBy = created && typeof created === "object" && "nom" in created ? String((created as { nom: unknown }).nom) : "";
  return {
    id: request.id,
    num: request.num,
    ref: request.ref,
    date: requestDate(toIsoDate(request.date), request.extra),
    beneficiaire: request.beneficiaire,
    adresse: request.adresse,
    montant: decimalToNumber(request.montant),
    nature: request.nature,
    mode: request.mode,
    produit: request.produit,
    status: request.status,
    source: request.source,
    pieces: jsonList(request.pieces),
    archived: request.archived,
    invoiceIds: jsonList(request.invoiceIds),
    payment: paymentState(invoices),
    transferSent: transferSent(request.extra),
    createdBy,
    remboursement: readRefund(request.extra),
    remboursementIncomplet: refundStatus(request.extra, request.nature) === "incomplet",
    retenue: readRetenue(request.extra),
    telecom: readDpMonths(request.extra),
  };
}

/** Liste des demandes de paiement (filtres : à valider, non payées, toutes ; recherche). */
export async function listRequests(
  actor: AuthUser,
  query: DpQuery,
): Promise<ActionResult<Paginated<PaymentRequestDTO> & { nextRef: string; toValidate: number; incomplete: number; canEdit: boolean; sumMontant: number }>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  const where: Prisma.PaymentRequestWhereInput = {
    ...(query.filtre === "a_valider" ? { status: "a_valider" } : {}),
    ...(query.q
      ? {
          OR: [
            { ref: { contains: query.q, mode: "insensitive" } },
            { beneficiaire: { contains: query.q, mode: "insensitive" } },
            { pieces: jsonArrayHas(query.q) },
            ...(Number.isFinite(Number(query.q.replace(/\s/g, "").replace(",", "."))) ? [{ montant: Number(query.q.replace(/\s/g, "").replace(",", ".")) }] : []),
          ],
        }
      : {}),
  };
  try {
    const [found, toValidate, next, light] = await Promise.all([
      db.paymentRequest.findMany({ where, orderBy: [{ createdAt: "desc" }, { num: "desc" }] }),
      db.paymentRequest.count({ where: { status: "a_valider" } }),
      nextNumber(Number(todayIso().slice(0, 4))),
      db.paymentRequest.findMany({ select: { extra: true, nature: true } }),
    ]);
    const incomplete = light.filter((request) => refundStatus(request.extra, request.nature) === "incomplet").length;
    const all = query.filtre === "incomplete" ? found.filter((request) => refundStatus(request.extra, request.nature) === "incomplet") : found;
    let list = all;
    let maps = await invoiceMaps(query.filtre === "non_payee" ? all : all.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE));
    if (query.filtre === "non_payee") {
      list = all.filter((request) => {
        const state = paymentState(linkedInvoices(request, maps.byLegacy, maps.debitByNumber)).state;
        return state === "non_payee" || state === "partielle";
      });
    }
    const page = list.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE);
    if (query.filtre !== "non_payee") maps = await invoiceMaps(page);
    return ok({
      items: page.map((request) => toDTO(request, linkedInvoices(request, maps.byLegacy, maps.debitByNumber))),
      total: list.length,
      page: query.page,
      pageSize: PAGE_SIZE,
      pageCount: Math.max(1, Math.ceil(list.length / PAGE_SIZE)),
      nextRef: requestRef(next, Number(todayIso().slice(0, 4))),
      toValidate,
      incomplete,
      canEdit: can(actor, "DP", "EDIT"),
      sumMontant: round2(list.reduce((sum, request) => sum + decimalToNumber(request.montant), 0)),
    });
  } catch (error) {
    console.error("[dp] liste :", error);
    return fail("Les demandes de paiement n'ont pas pu être chargées.", "DATABASE");
  }
}

/** Détail d'une demande. */
export async function getRequest(actor: AuthUser, id: string): Promise<ActionResult<{ request: PaymentRequestDTO; canEdit: boolean; isAdmin: boolean }>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  const request = await db.paymentRequest.findUnique({ where: { id } });
  if (!request) return fail("Demande introuvable.", "NOT_FOUND");
  const maps = await invoiceMaps([request]);
  return ok({ request: toDTO(request, linkedInvoices(request, maps.byLegacy, maps.debitByNumber)), canEdit: can(actor, "DP", "EDIT"), isAdmin: actor.isAdmin });
}

/** Prochain numéro de l'année : la numérotation repart à 0001 chaque 1er janvier (« 0001/2027AS »). */
async function nextNumber(year: number): Promise<number> {
  const max = await db.paymentRequest.aggregate({ _max: { num: true }, where: { ref: { endsWith: `/${year}AS` } } });
  return (max._max.num ?? 0) + 1;
}


/**
 * Reporte la retenue d'une demande sur sa facture (`extra.retenueDp`) quand la demande n'en regroupe qu'une : le virement du net
 * solde alors la facture au lieu de la laisser « à payer » du montant de la retenue. Sans retenue, la marque est retirée.
 * Une demande qui regroupe plusieurs factures n'est pas touchée (on ne sait pas sur laquelle porte la retenue).
 */
async function syncInvoiceRetenue(invoiceIds: readonly string[], total: number): Promise<void> {
  if (invoiceIds.length !== 1) return;
  const row = await db.invoice.findUnique({ where: { legacyId: invoiceIds[0]! } });
  if (!row || row.status !== "EN_ATTENTE") return;
  const extra = extraObject(row.extra);
  const same = total > 0 ? extra.retenueDp === round2(total) : extra.retenueDp === undefined;
  if (same) return;
  if (total > 0) extra.retenueDp = round2(total);
  else delete extra.retenueDp;
  await db.invoice.update({ where: { id: row.id }, data: { extra: extra as Prisma.InputJsonObject } });
}

/** Enregistre les modifications d'une demande ; `validate` la passe « émise ». */
export async function updateRequest(actor: AuthUser, input: DpUpdateInput): Promise<ActionResult<PaymentRequestDTO>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  try {
    const current = await db.paymentRequest.findUnique({ where: { id: input.id } });
    if (!current) return fail("Demande introuvable.", "NOT_FOUND");
    let nature = input.nature;
    const extra: Record<string, unknown> = { ...extraObject(current.extra) };
    if (input.remboursement) {
      const companies = await getRefundCompanies();
      const compagnie = normalizeCompany(input.remboursement.compagnie);
      const known = companies.find((company) => company.nom === compagnie);
      if (!known) return fail(`La compagnie « ${compagnie} » n'est pas dans la liste.`, "VALIDATION");
      if (known.succursales.length > 0 && !known.succursales.includes(input.remboursement.succursale)) return fail(`Choisissez la succursale ${known.nom}.`, "VALIDATION");
      const agence = input.remboursement.agence.replace(/\s+/g, " ").trim();
      const employees = known.nom === EMPLOYEES_COMPANY;
      if (!employees && known.succursales.length > 0 && !agence) return fail("Indiquez l'agence du client remboursé.", "VALIDATION");
      const info: RefundInfo = {
        compagnie: known.nom,
        succursale: employees ? "" : known.succursales.length > 0 ? input.remboursement.succursale : DIRECTION_GENERALE,
        ...(employees || !agence ? {} : { agence }),
      };
      extra.remboursement = info;
      nature = refundNature(info);
    } else {
      delete extra.remboursement;
    }
    if (operatorOf(input.beneficiaire)) {
      // Opérateur télécom : les mois payés sont obligatoires, pour savoir quels mois ont été réglés.
      if (!input.telecom) return fail("Pour un opérateur télécom, indiquez les mois payés (premier mois, et dernier mois si plusieurs mois à la fois).", "VALIDATION");
      if (operatorOf(input.beneficiaire) === "Algérie Télécom" && !AT_LINES.some((name) => name === input.telecom?.ligne)) return fail("Algérie Télécom : choisissez le type de ligne (voix IP ou ligne fixe).", "VALIDATION");
      const months = { periode: input.telecom.periode, periodeFin: input.telecom.periodeFin > input.telecom.periode ? input.telecom.periodeFin : "", ligne: input.telecom.ligne };
      extra.telecom = months;
      nature = natureWithMonths(nature, months);
    } else {
      delete extra.telecom;
      nature = natureWithMonths(nature, null);
    }
    if (input.retenue) extra.retenue = { lignes: input.retenue.lignes.map((line) => ({ dossier: line.dossier, facture: line.facture, date: line.date, montant: round2(line.montant) })), motif: input.retenue.motif };
    else delete extra.retenue;
    // Une retenue crée automatiquement l'avoir à faire signer au prestataire (numéro AV-<réf. de la demande>) ; retirée, l'avoir est marqué annulé.
    const previousRetenue = readRetenue(current.extra);
    const retenueChanged = JSON.stringify(previousRetenue?.lignes ?? []) !== JSON.stringify(readRetenue({ retenue: extra.retenue })?.lignes ?? []);
    const avoirRecord = nextAvoirRecord(readAvoirRetenue(current.extra), Boolean(input.retenue), retenueChanged, current.ref, actor.name, todayIso(), new Date().toISOString());
    if (avoirRecord) extra.avoirRetenue = avoirRecord;
    else delete extra.avoirRetenue;
    if (input.validate) extra.valideeLe = new Date().toISOString();
    const updated = await db.paymentRequest.update({
      where: { id: input.id },
      data: {
        // La date d'établissement d'origine ne change jamais (elle date le passif) : on ne la renseigne que si la demande n'en avait pas.
        ...(current.date ? {} : { date: fromIsoDate(input.date) }),
        beneficiaire: input.beneficiaire,
        adresse: input.adresse,
        montant: input.montant,
        nature,
        extra: extra as Prisma.InputJsonObject,
        mode: input.mode,
        produit: input.produit,
        pieces: input.pieces.filter(Boolean),
        ...(input.validate ? { status: "emise" } : {}),
      },
    });
    await syncInvoiceRetenue(jsonList(updated.invoiceIds), input.retenue ? retenueTotal(input.retenue.lignes) : 0);
    await logAction(actor, input.validate ? "Validation demande de paiement" : "Modification demande de paiement", `${updated.ref} – ${updated.beneficiaire} – ${formatDA(input.montant)}${input.retenue ? ` (net après retenue de ${formatDA(retenueTotal(input.retenue.lignes))} sur ${input.retenue.lignes.length} dossier(s)${avoirRecord && !readAvoirRetenue(current.extra) ? `, avoir ${avoirRecord.num} créé` : ""})` : ""}`);
    const maps = await invoiceMaps([updated]);
    return ok(toDTO(updated, linkedInvoices(updated, maps.byLegacy, maps.debitByNumber)));
  } catch (error) {
    console.error("[dp] modification :", error);
    return fail("La demande n'a pas pu être enregistrée.", "DATABASE");
  }
}

export async function createWithNextNumber(data: Omit<Prisma.PaymentRequestCreateInput, "num" | "ref" | "legacyId">): Promise<PaymentRequest> {
  const year = Number(todayIso().slice(0, 4));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const num = (await nextNumber(year)) + attempt;
    try {
      return await db.paymentRequest.create({ data: { ...data, num, ref: requestRef(num, year), legacyId: requestLegacyId(num, year) } });
    } catch (error) {
      if (!(error instanceof Error) || !/Unique constraint|P2002/.test(`${error.message} ${(error as { code?: string }).code ?? ""}`)) throw error;
    }
  }
  throw new Error("Numérotation des demandes impossible.");
}

/**
 * Crée une demande de paiement à partir de factures fournisseurs en attente (même logique que l'ancienne version) :
 * montant = reste à payer, bénéficiaire = tiers de la première facture, pièces jointes = factures.
 */
export async function createFromInvoices(actor: AuthUser, input: DpCreateInput): Promise<ActionResult<{ id: string; ref: string }>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  return buildFromInvoices(actor, input);
}

/**
 * Crée automatiquement la demande de paiement d'une facture fournisseur qui vient d'être enregistrée.
 * Aucun droit « Demandes de paiement » n'est exigé (c'est la saisie de la facture qui la déclenche) ;
 * sans effet pour une facture partenaire, un salaire, une facture annulée ou déjà liée à une demande.
 * Un échec ne bloque jamais l'enregistrement de la facture.
 */
export async function autoRequestForInvoice(actor: AuthUser, invoiceId: string): Promise<string | null> {
  try {
    const row = await db.invoice.findUnique({ where: { id: invoiceId } });
    if (!row || row.sens !== "DEBIT" || row.status !== "EN_ATTENTE" || jsonList(row.paymentRefs).length > 0) return null;
    if (toPayable(row).payroll) return null;
    const result = await buildFromInvoices(actor, { invoiceIds: [row.id] });
    return result.success ? result.data.ref : null;
  } catch (error) {
    console.error("[dp] création automatique impossible :", error);
    return null;
  }
}

/** Demande de paiement dont le montant vient d'être corrigé (reprise par l'état des virements et l'alerte aux administrateurs). */
export interface RequestAmountChange {
  id: string;
  ref: string;
  beneficiaire: string;
  before: number;
  after: number;
  /** Nom du fichier d'état des virements déjà généré pour cette demande, le cas échéant. */
  sent: string;
}

function sentRefOf(extra: unknown): string {
  const value = extra && typeof extra === "object" ? (extra as Record<string, unknown>).virEnvoi : null;
  if (!value) return "";
  if (typeof value === "string") return value;
  const ref = (value as Record<string, unknown>).ref;
  return typeof ref === "string" ? ref : "";
}

/**
 * Après un changement de montant sur une facture fournisseur : recalcule le montant des demandes de paiement
 * qui la contiennent (total des restes à payer de leurs factures). Un échec ne bloque pas la modification.
 */
export async function syncRequestsAmount(actor: AuthUser, invoice: { legacyId: string }): Promise<RequestAmountChange[]> {
  const changes: RequestAmountChange[] = [];
  try {
    const requests = await db.paymentRequest.findMany({ where: { invoiceIds: jsonArrayHas(invoice.legacyId) } });
    for (const request of requests) {
      const rows = await db.invoice.findMany({ where: { legacyId: { in: jsonList(request.invoiceIds) } } });
      if (rows.length === 0) continue;
      const retenue = readRetenue(request.extra);
      const total = Math.max(0, round2(rows.map(toPayable).reduce((sum, item) => sum + (remaining(item) || item.montant), 0) - (retenue?.total ?? 0)));
      const before = decimalToNumber(request.montant);
      if (total === before) continue;
      await db.paymentRequest.update({ where: { id: request.id }, data: { montant: total } });
      await logAction(actor, "Montant de demande de paiement corrigé", `${request.ref} : ${formatDA(before)} → ${formatDA(total)}`);
      changes.push({ id: request.id, ref: request.ref, beneficiaire: request.beneficiaire, before, after: total, sent: sentRefOf(request.extra) });
    }
  } catch (error) {
    console.error("[dp] synchronisation du montant impossible :", error);
  }
  return changes;
}

/**
 * Appelée quand une facture fournisseur est supprimée : sa demande de paiement disparaît avec elle si elle est encore
 * « à valider » et sans virement envoyé. Si la demande regroupe d'autres factures, la facture en est seulement retirée
 * et le montant recalculé. Une demande déjà émise ou virée est conservée (à traiter à la main).
 */
export async function detachDeletedInvoice(actor: AuthUser, invoice: { legacyId: string; id: string }): Promise<string[]> {
  const notes: string[] = [];
  try {
    const requests = await db.paymentRequest.findMany({ where: { invoiceIds: jsonArrayHas(invoice.legacyId) } });
    for (const request of requests) {
      const others = jsonList(request.invoiceIds).filter((id) => id !== invoice.legacyId);
      const locked = request.status !== "a_valider" || transferSent(request.extra) !== null;
      if (others.length === 0 && !locked) {
        await db.paymentRequest.delete({ where: { id: request.id } });
        await logAction(actor, "Suppression demande de paiement", `${request.ref} – ${request.beneficiaire} (facture supprimée)`);
        notes.push(`${request.ref} supprimée`);
      } else if (others.length > 0 && !locked) {
        const rows = await db.invoice.findMany({ where: { legacyId: { in: others } } });
        const total = Math.max(0, round2(rows.map(toPayable).reduce((sum, item) => sum + (remaining(item) || item.montant), 0) - (readRetenue(request.extra)?.total ?? 0)));
        await db.paymentRequest.update({ where: { id: request.id }, data: { invoiceIds: others, montant: total } });
        await logAction(actor, "Demande de paiement mise à jour", `${request.ref} : facture retirée, nouveau montant ${formatDA(total)}`);
        notes.push(`${request.ref} mise à jour`);
      } else {
        notes.push(`${request.ref} conservée (déjà émise ou virée)`);
      }
    }
  } catch (error) {
    console.error("[dp] nettoyage après suppression impossible :", error);
  }
  return notes;
}

async function buildFromInvoices(actor: AuthUser, input: DpCreateInput): Promise<ActionResult<{ id: string; ref: string }>> {
  try {
    const rows = await db.invoice.findMany({ where: { id: { in: input.invoiceIds } } });
    const invoices = rows.map(toPayable);
    if (invoices.length !== input.invoiceIds.length) return fail("Facture introuvable.", "NOT_FOUND");
    if (invoices.some((invoice) => invoice.sens !== "DEBIT")) return fail("Une demande de paiement ne concerne que des factures fournisseurs (débit).", "VALIDATION");
    if (invoices.some((invoice) => invoice.payroll)) return fail("Les salaires, CNAS et G50 ne passent pas par les demandes de paiement.", "VALIDATION");
    const first = invoices[0];
    if (!first) return fail("Choisissez au moins une facture.", "VALIDATION");
    // Verrou : une facture déjà réglée, ou déjà présente ailleurs avec le même numéro et le même montant, ne repart pas en demande.
    const settled = invoices.find((invoice) => invoice.status === "REGLE");
    if (settled) return fail(settledInvoiceMessage({ tiers: settled.tiers, numero: settled.numero, montant: settled.montant }, settled.dateOperation ?? ""), "CONFLICT");
    const blocked = await checkTwins(invoices.map((invoice) => ({ tiers: invoice.tiers, numero: invoice.numero, montant: invoice.montant, ownId: invoice.id, ownRefs: jsonList(invoice.paymentRefs) })));
    if (blocked) return fail(blocked, "CONFLICT");
    const total = round2(invoices.reduce((sum, invoice) => sum + (remaining(invoice) || invoice.montant), 0));
    const created = await createWithNextNumber({
      date: fromIsoDate(todayIso()),
      beneficiaire: (first.tiers || first.categorie).toUpperCase(),
      montant: total,
      nature: "Règlement de facture prestataire",
      mode: rows[0]?.mode === "CHEQUE" ? "CHEQUE" : "VIRMT",
      produit: productOfInvoice(first.categorie, rows[0]?.nature ?? ""),
      status: "a_valider",
      source: "auto",
      invoiceIds: invoices.map((invoice) => invoice.legacyId),
      pieces: invoices.map((invoice) => `FACTURE N°: ${invoice.numero || "sans n°"}${invoice.dateFacture ? ` du ${formatDate(invoice.dateFacture)}` : ""}`),
      extra: { factures: invoices.map((invoice) => ({ n: invoice.numero, d: invoice.dateFacture ?? "" })), cree: { nom: actor.name, par: actor.id, le: new Date().toISOString() } },
    });
    for (const invoice of invoices) {
      await db.invoice.update({ where: { id: invoice.id }, data: { paymentRefs: [...new Set([...jsonList(invoice.paymentRefs), created.ref])] } });
    }
    await logAction(actor, "Création demande de paiement", `${created.ref} – ${created.beneficiaire} – ${formatDA(total)}`);
    return ok({ id: created.id, ref: created.ref });
  } catch (error) {
    console.error("[dp] création :", error);
    return fail("La demande n'a pas pu être créée.", "DATABASE");
  }
}

/** Relie une demande à des factures fournisseurs (remplace la liaison précédente). */
export async function linkInvoices(actor: AuthUser, input: DpLinkInput): Promise<ActionResult<true>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id: input.id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const chosen = await db.invoice.findMany({ where: { id: { in: input.invoiceIds }, sens: "DEBIT" } });
    const previous = await db.invoice.findMany({ where: { paymentRefs: jsonArrayHas(request.ref) } });
    await db.$transaction(async (tx) => {
      for (const invoice of previous) {
        if (!chosen.some((row) => row.id === invoice.id)) await tx.invoice.update({ where: { id: invoice.id }, data: { paymentRefs: jsonList(invoice.paymentRefs).filter((ref) => ref !== request.ref) } });
      }
      for (const invoice of chosen) await tx.invoice.update({ where: { id: invoice.id }, data: { paymentRefs: [...new Set([...jsonList(invoice.paymentRefs), request.ref])] } });
      await tx.paymentRequest.update({ where: { id: request.id }, data: { invoiceIds: chosen.map((invoice) => invoice.legacyId) } });
    });
    await logAction(actor, "Demande de paiement reliée", `${request.ref} → ${chosen.length} facture(s)`);
    return ok(true);
  } catch (error) {
    console.error("[dp] liaison :", error);
    return fail("La liaison n'a pas pu être enregistrée.", "DATABASE");
  }
}

/** Supprime une demande (administrateurs). Les factures reliées perdent la référence. */
export async function deleteRequest(actor: AuthUser, id: string): Promise<ActionResult<true>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  const request = await db.paymentRequest.findUnique({ where: { id } });
  if (!request) return fail("Demande introuvable.", "NOT_FOUND");
  const linked = await db.invoice.findMany({ where: { paymentRefs: jsonArrayHas(request.ref) } });
  await db.$transaction(async (tx) => {
    for (const invoice of linked) await tx.invoice.update({ where: { id: invoice.id }, data: { paymentRefs: jsonList(invoice.paymentRefs).filter((ref) => ref !== request.ref) } });
    await tx.paymentRequest.delete({ where: { id } });
  });
  await logAction(actor, "Suppression demande de paiement", `${request.ref} – ${request.beneficiaire} – ${formatDA(decimalToNumber(request.montant))}`, false, { entity: "PaymentRequest", entityId: request.legacyId, avant: snapshotOf(request), apres: {} });
  return ok(true);
}

/** Factures fournisseurs en attente proposées pour une demande (recherche par tiers ou n°). */
export async function invoiceOptions(actor: AuthUser, search: string): Promise<ActionResult<DpInvoiceOption[]>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  const rows = await db.invoice.findMany({
    where: {
      sens: "DEBIT",
      status: "EN_ATTENTE",
      payroll: false,
      ...(search ? { OR: [{ tiers: { contains: search, mode: "insensitive" } }, { numero: { contains: search, mode: "insensitive" } }, { categorie: { contains: search, mode: "insensitive" } }] } : {}),
    },
    orderBy: [{ tiers: "asc" }, { dateFacture: "asc" }],
    take: 150,
  });
  return ok(
    rows.map((row) => {
      const payable = toPayable(row);
      return {
        id: row.id,
        tiers: row.tiers,
        label: `${row.tiers || row.categorie}${row.numero ? ` · ${row.numero}` : ""}${payable.dateFacture ? ` · ${formatDate(payable.dateFacture)}` : ""}`,
        montant: remaining(payable) || payable.montant,
        dateFacture: payable.dateFacture,
        linkedRef: jsonList(row.paymentRefs)[0] ?? null,
      };
    }),
  );
}

export async function productGuesser(): Promise<(beneficiaire: string) => DpProduct | ""> {
  const [requests, invoices] = await Promise.all([
    db.paymentRequest.findMany({ select: { beneficiaire: true, produit: true } }),
    db.invoice.findMany({ where: { sens: "DEBIT" }, select: { tiers: true, categorie: true } }),
  ]);
  const votes = new Map<string, Map<string, number>>();
  const vote = (name: string, product: string, weight: number): void => {
    const key = beneficiaryKey(name);
    if (!key || !product) return;
    const bucket = votes.get(key) ?? new Map<string, number>();
    bucket.set(product, (bucket.get(product) ?? 0) + weight);
    votes.set(key, bucket);
  };
  for (const request of requests) vote(request.beneficiaire, request.produit, 2);
  for (const invoice of invoices) vote(invoice.tiers, productFromCategory(invoice.categorie), 1);
  return (beneficiaire) => {
    const bucket = votes.get(beneficiaryKey(beneficiaire));
    if (!bucket) return "";
    const best = [...bucket.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    return (["Assistance routière", "BDG", "Tiers payant", "Autre"] as const).find((product) => product === best) ?? "";
  };
}

function sameContent(existing: PaymentRequest, request: ImportedRequest): boolean {
  const clean = (value: string): string => value.replace(/\s+/g, " ").trim();
  return (
    clean(existing.beneficiaire) === clean(request.beneficiaire) &&
    clean(existing.mode) === clean(request.mode) &&
    clean(existing.produit) === clean(request.produit) &&
    clean(existing.adresse) === clean(request.adresse) &&
    Math.abs(decimalToNumber(existing.montant) - request.montant) <= 0.01 &&
    jsonList(existing.pieces).map(clean).join("|") === request.pieces.map(clean).join("|")
  );
}

async function buildPlan(file: DpFile): Promise<ActionResult<{ plan: DpImportPlan; existing: Map<string, PaymentRequest> }>> {
  let sheets;
  try {
    sheets = readWorkbook(file.bytes);
  } catch (error) {
    console.error("[dp] lecture :", error);
    return fail("Ce fichier n'a pas pu être lu.", "VALIDATION");
  }
  const items = parseRequestWorkbook(sheets, await productGuesser());
  if (items.length === 0) return fail("Aucune demande trouvée : chaque feuille doit porter le n° de demande en E4 (modèle habituel).", "VALIDATION");
  const all = await db.paymentRequest.findMany({ where: { num: { in: items.map((item) => item.num) } }, orderBy: { legacyId: "asc" } });
  const byNum = new Map<number, PaymentRequest[]>();
  for (const request of all) byNum.set(request.num, [...(byNum.get(request.num) ?? []), request]);
  const seen = new Map<number, number>();
  const plan: DpImportPlan = { sheets: items.length, add: [], update: [], unchanged: 0, deduced: items.filter((item) => item.produitDeduit).length, unknownProduct: items.filter((item) => !item.produit).length };
  const existing = new Map<string, PaymentRequest>();
  for (const item of items) {
    const occurrence = seen.get(item.num) ?? 0;
    seen.set(item.num, occurrence + 1);
    const itemYear = refYear(item.ref);
    const candidates = (byNum.get(item.num) ?? []).filter((request) => {
      const known = refYear(request.ref);
      return itemYear === null || known === null || known === itemYear;
    });
    const match = candidates[occurrence];
    if (!match) {
      plan.add.push(item);
      continue;
    }
    if (!sameContent(match, item) && match.source !== "auto") {
      plan.update.push({ id: match.id, ref: match.ref, request: item });
      existing.set(match.id, match);
    } else {
      plan.unchanged += 1;
    }
  }
  return ok({ plan, existing });
}

/** Lit un classeur de demandes de paiement et prépare l'import (nouvelles, modifiées, inchangées). */
export async function previewRequestImport(actor: AuthUser, file: DpFile): Promise<ActionResult<DpImportPlan>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  const built = await buildPlan(file);
  return built.success ? ok(built.data.plan) : built;
}

/** Applique l'import : crée les nouvelles demandes et met à jour les modifiées. Renvoie les demandes créées. */
export async function applyRequestImport(actor: AuthUser, file: DpFile): Promise<ActionResult<{ created: string[]; updated: number }>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  const built = await buildPlan(file);
  if (!built.success) return built;
  const { plan, existing } = built.data;
  // Verrou : une nouvelle demande qui reprend une facture déjà réglée ou déjà demandée (même prestataire, même numéro, même montant) bloque l'import.
  for (const item of plan.add) {
    if (item.factures.length !== 1 || !item.factures[0]?.n) continue;
    const blocked = await checkTwins([{ tiers: item.beneficiaire, numero: item.factures[0].n, montant: item.montant }]);
    if (blocked) return fail(`Demande ${item.ref} : ${blocked} Rien n'a été importé.`, "CONFLICT");
  }
  const created: string[] = [];
  try {
    for (const item of plan.add) {
      let suffix = "";
      const baseId = requestLegacyId(item.num, refYear(item.ref) ?? Number(todayIso().slice(0, 4)));
      while (await db.paymentRequest.findUnique({ where: { legacyId: `${baseId}${suffix}` } })) suffix += "b";
      const row = await db.paymentRequest.create({
        data: {
          legacyId: `${baseId}${suffix}`,
          num: item.num,
          ref: item.ref,
          beneficiaire: item.beneficiaire,
          adresse: item.adresse,
          montant: item.montant,
          nature: item.nature,
          mode: item.mode,
          produit: item.produit,
          status: "emise",
          source: "excel",
          pieces: item.pieces,
          extra: { factures: item.factures, typeAuto: item.produitDeduit, cree: { nom: actor.name, par: actor.id, le: new Date().toISOString() } },
        },
      });
      created.push(row.id);
    }
    for (const change of plan.update) {
      const base = existing.get(change.id);
      await db.paymentRequest.update({
        where: { id: change.id },
        data: {
          beneficiaire: change.request.beneficiaire,
          adresse: change.request.adresse,
          montant: change.request.montant,
          nature: change.request.nature,
          mode: change.request.mode,
          produit: change.request.produit,
          pieces: change.request.pieces,
          extra: { ...extraObject(base?.extra ?? {}), factures: change.request.factures } as Prisma.InputJsonObject,
        },
      });
    }
    await logAction(actor, "Import demandes de paiement", `${file.name} : ${plan.add.length} nouvelles, ${plan.update.length} modifiées`);
    return ok({ created, updated: plan.update.length });
  } catch (error) {
    console.error("[dp] import :", error);
    return fail(`L'import a échoué (${created.length} demande(s) déjà créée(s)).`, "DATABASE");
  }
}

/** Demandes de paiement liées à une facture (par identifiant ou par référence), pour le bouton d'impression. */
export async function requestIdsForInvoice(actor: AuthUser, invoiceId: string): Promise<Array<{ id: string; ref: string }>> {
  if (!can(actor, "DP")) return [];
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId }, select: { legacyId: true, paymentRefs: true } });
  if (!invoice) return [];
  const paymentRefs = jsonList(invoice.paymentRefs);
  const rows = await db.paymentRequest.findMany({
    where: { OR: [{ invoiceIds: jsonArrayHas(invoice.legacyId) }, ...(paymentRefs.length ? [{ ref: { in: paymentRefs } }] : [])] },
    select: { id: true, ref: true },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  return rows;
}


/** Plafond d'une impression multiple (le lien d'impression porte les identifiants). */
export const DP_PRINT_MAX = 100;

/**
 * Demandes proposées à l'impression multiple, des plus récentes aux plus anciennes (400 au plus).
 * « non_payee » : non payées ou partiellement payées ; « a_valider » : en attente de validation ; « toutes ».
 */
export async function listPrintableRequests(actor: AuthUser, query: DpPrintListInput): Promise<ActionResult<DpPrintableDTO[]>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  try {
    const all = await db.paymentRequest.findMany({
      where: query.filtre === "a_valider" ? { status: "a_valider" } : {},
      orderBy: [{ createdAt: "desc" }, { num: "desc" }],
      take: 400,
    });
    const maps = await invoiceMaps(all);
    const items = all.map((request) => toDTO(request, linkedInvoices(request, maps.byLegacy, maps.debitByNumber)));
    const kept = query.filtre === "non_payee" ? items.filter((item) => item.payment.state === "non_payee" || item.payment.state === "partielle") : items;
    return ok(
      kept.map((item) => ({
        id: item.id,
        ref: item.ref,
        date: item.date,
        beneficiaire: item.beneficiaire,
        montant: item.montant,
        produit: item.produit,
        mode: item.mode,
        status: item.status,
        paymentState: item.payment.state,
        paymentLabel: item.payment.label,
      })),
    );
  } catch (error) {
    console.error("[demandes] liste d'impression :", error);
    return fail("Impossible de charger les demandes à imprimer.", "DATABASE");
  }
}
