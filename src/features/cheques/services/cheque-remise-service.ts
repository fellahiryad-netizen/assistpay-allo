import { db } from "@/lib/db";
import type { Invoice, Prisma } from "@/generated/prisma/client";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { chequeNumberKey, remiseBalanced, remiseGap, virementBalanced, type ChequeRemise, type RemiseLite } from "@/features/cheques/lib/cheques-remise";
import { readExtra } from "@/features/invoices/services/invoice-extra";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import { fail, ok, type ActionResult } from "@/types";
import { toIsoDate } from "@/utils/dates";
import { formatDA } from "@/utils/format";

const KEY = "cheques-remise";

/** Facture couverte par un chèque en remise. */
export interface RemiseInvoice {
  id: string;
  tiers: string;
  numero: string;
  libelle: string;
  montant: number;
  dateFacture: string | null;
  status: "EN_ATTENTE" | "REGLE";
  dateOperation: string | null;
}

/** Chèque en remise avec l'état de ses factures. */
export interface RemiseView extends ChequeRemise {
  invoices: RemiseInvoice[];
  /** « en_remise » : factures en attente ; « rapproche » : toutes réglées au relevé ; « annule » : retiré. */
  state: "en_remise" | "rapproche" | "annule";
  /** Date du règlement (date du relevé) quand le chèque est rapproché. */
  reglesLe: string | null;
}

/** Facture en attente que l'on peut ajouter à un chèque. */
export type RemiseCandidate = Omit<RemiseInvoice, "status" | "dateOperation">;

function read(value: Prisma.JsonValue | undefined): ChequeRemise[] {
  const items = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).items : null;
  return Array.isArray(items) ? (items as ChequeRemise[]) : [];
}

async function load(): Promise<ChequeRemise[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return read(row?.value);
}

async function save(items: ChequeRemise[]): Promise<void> {
  const value = JSON.parse(JSON.stringify({ items: items.slice(0, 500) })) as Prisma.InputJsonValue;
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

function extraObject(value: Prisma.JsonValue): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

function toInvoice(row: Invoice): RemiseInvoice {
  return {
    id: row.id,
    tiers: row.tiers,
    numero: row.numero,
    libelle: row.libelle,
    montant: decimalToNumber(row.montant),
    dateFacture: toIsoDate(row.dateFacture),
    status: row.status === "REGLE" ? "REGLE" : "EN_ATTENTE",
    dateOperation: toIsoDate(row.dateOperation),
  };
}

/** Chèques en remise et factures clients encore libres, pour la fenêtre de saisie (accès aux factures clients). */
export async function listChequeRemises(actor: AuthUser): Promise<ActionResult<{ remises: RemiseView[]; candidates: RemiseCandidate[]; canEdit: boolean }>> {
  const guard = requireAccess(actor, "FCLI");
  if (!guard.success) return guard;
  try {
    const items = (await load()).filter((item) => item.sens !== "DEBIT");
    const ids = [...new Set(items.flatMap((item) => item.invoiceIds))];
    const rows = ids.length ? await db.invoice.findMany({ where: { id: { in: ids } } }) : [];
    const remises = items.map((item): RemiseView => {
      const invoices = item.invoiceIds.map((id) => rows.find((row) => row.id === id)).filter((row): row is Invoice => Boolean(row)).map(toInvoice);
      const settled = invoices.length > 0 && invoices.every((invoice) => invoice.status === "REGLE");
      const dates = invoices.map((invoice) => invoice.dateOperation).filter((date): date is string => Boolean(date)).sort();
      return { ...item, invoices, state: item.status === "annule" ? "annule" : settled ? "rapproche" : "en_remise", reglesLe: settled ? (dates[dates.length - 1] ?? null) : null };
    });
    const taken = new Set(items.filter((item) => item.status === "remise").flatMap((item) => item.invoiceIds));
    const pending = await db.invoice.findMany({ where: { sens: "CREDIT", status: "EN_ATTENTE", archived: false, payroll: false }, orderBy: [{ tiers: "asc" }, { dateFacture: "asc" }] });
    const candidates = pending
      .filter((row) => !taken.has(row.id) && (readExtra(row.extra).paiements ?? []).length === 0)
      .map((row): RemiseCandidate => {
        const { status: _status, dateOperation: _date, ...rest } = toInvoice(row);
        return rest;
      });
    return ok({ remises, candidates, canEdit: requireAccess(actor, "FCLI", "EDIT").success });
  } catch (error) {
    console.error("[cheques] liste impossible :", error);
    return fail("Les chèques en remise n'ont pas pu être chargés.", "DATABASE");
  }
}

/** Données d'un nouveau chèque en remise. */
export interface NewRemiseInput {
  numero: string;
  banque: string;
  montant: number;
  dateRemise: string;
  invoiceIds: string[];
}

/** Enregistre un chèque en remise : les factures restent en attente jusqu'au rapprochement du relevé. */
export async function createChequeRemise(actor: AuthUser, input: NewRemiseInput): Promise<ActionResult<{ id: string }>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  try {
    if (!chequeNumberKey(input.numero)) return fail("Le numéro du chèque doit comporter au moins 5 chiffres.", "VALIDATION");
    const items = await load();
    const key = chequeNumberKey(input.numero);
    if (items.some((item) => item.status === "remise" && chequeNumberKey(item.numero) === key)) return fail("Ce chèque est déjà en remise.", "CONFLICT");
    const rows = await db.invoice.findMany({ where: { id: { in: input.invoiceIds } } });
    if (rows.length !== new Set(input.invoiceIds).size) return fail("Une des factures est introuvable.", "NOT_FOUND");
    const taken = new Set(items.filter((item) => item.status === "remise").flatMap((item) => item.invoiceIds));
    const bad = rows.find((row) => row.sens !== "CREDIT" || row.status !== "EN_ATTENTE" || taken.has(row.id));
    if (bad) return fail(`La facture ${bad.numero || bad.tiers} n'est plus disponible (déjà réglée ou déjà sur un autre chèque).`, "CONFLICT");
    const amounts = rows.map((row) => decimalToNumber(row.montant));
    if (!remiseBalanced(input.montant, amounts)) {
      const gap = remiseGap(input.montant, amounts);
      return fail(`La somme des factures ne correspond pas au global du chèque : il ${gap > 0 ? "manque" : "y a en trop"} ${formatDA(Math.abs(gap))}.`, "VALIDATION");
    }
    const remise: ChequeRemise = { id: `cr-${crypto.randomUUID()}`, numero: input.numero.trim(), banque: input.banque.trim(), montant: input.montant, dateRemise: input.dateRemise, invoiceIds: rows.map((row) => row.id), status: "remise", by: actor.name, at: new Date().toISOString() };
    for (const row of rows) {
      const extra = { ...extraObject(row.extra), chequeRemise: { id: remise.id, numero: remise.numero, banque: remise.banque } } as Prisma.InputJsonObject;
      await db.invoice.update({ where: { id: row.id }, data: { extra, updatedById: actor.id } });
    }
    await save([remise, ...items]);
    await logAction(actor, "Chèque mis en remise", `Chèque ${remise.numero} (${remise.banque || "banque non précisée"}) – ${formatDA(remise.montant)} – ${rows.length} facture(s) : ${rows.map((row) => row.numero || row.tiers).join(", ")}`);
    return ok({ id: remise.id });
  } catch (error) {
    console.error("[cheques] enregistrement impossible :", error);
    return fail("Le chèque n'a pas pu être enregistré.", "DATABASE");
  }
}

/** Un virement du découpage d'un virement global : son montant et ses factures. */
export interface NewVirementLigne {
  invoiceIds: string[];
}

/** Données d'un virement global à recevoir. */
export interface NewVirementInput {
  payeur: string;
  reference: string;
  /** Montant global annoncé par le payeur. */
  montant: number;
  /** Date prévue (ou d'exécution annoncée) du virement. */
  dateRemise: string;
  /** Groupes de factures : un groupe par virement (un seul groupe si le virement n'est pas découpé). */
  lignes: NewVirementLigne[];
}

/**
 * Enregistre un virement global à recevoir : les factures restent en attente et le relevé les rapprochera tout seul quand le montant
 * du global (ou d'un des virements du découpage) apparaîtra. La somme des factures doit égaler le global à 2 centimes près.
 */
export async function createVirementRemise(actor: AuthUser, input: NewVirementInput): Promise<ActionResult<{ id: string }>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  try {
    const ids = input.lignes.flatMap((ligne) => ligne.invoiceIds);
    if (new Set(ids).size !== ids.length) return fail("Une facture est cochée dans deux virements.", "VALIDATION");
    if (input.lignes.some((ligne) => ligne.invoiceIds.length === 0)) return fail("Chaque virement doit couvrir au moins une facture.", "VALIDATION");
    const items = await load();
    const rows = await db.invoice.findMany({ where: { id: { in: ids } } });
    if (rows.length !== ids.length) return fail("Une des factures est introuvable.", "NOT_FOUND");
    const taken = new Set(items.filter((item) => item.status === "remise").flatMap((item) => item.invoiceIds));
    const bad = rows.find((row) => row.sens !== "CREDIT" || row.status !== "EN_ATTENTE" || taken.has(row.id));
    if (bad) return fail(`La facture ${bad.numero || bad.tiers} n'est plus disponible (déjà réglée ou déjà dans une remise).`, "CONFLICT");
    const amountOf = (id: string): number => {
      const row = rows.find((item) => item.id === id);
      return row ? decimalToNumber(row.montant) : 0;
    };
    const amounts = ids.map(amountOf);
    if (!virementBalanced(input.montant, amounts)) {
      const gap = remiseGap(input.montant, amounts);
      return fail(`La somme des factures ne correspond pas au global : il ${gap > 0 ? "manque" : "y a en trop"} ${formatDA(Math.abs(gap))}.`, "VALIDATION");
    }
    const lignes = input.lignes.map((ligne) => ({ invoiceIds: ligne.invoiceIds, montant: Math.round(ligne.invoiceIds.reduce((sum, id) => sum + amountOf(id), 0) * 100) / 100 }));
    const remise: ChequeRemise = {
      id: `cr-${crypto.randomUUID()}`,
      numero: input.reference.trim() || `Virement ${input.payeur.trim()}`,
      banque: "",
      montant: input.montant,
      dateRemise: input.dateRemise,
      invoiceIds: ids,
      status: "remise",
      by: actor.name,
      at: new Date().toISOString(),
      mode: "virement",
      payeur: input.payeur.trim(),
      lignes: lignes.length > 1 ? lignes : undefined,
    };
    for (const row of rows) {
      const extra = { ...extraObject(row.extra), chequeRemise: { id: remise.id, numero: remise.numero, banque: "", mode: "virement" } } as Prisma.InputJsonObject;
      await db.invoice.update({ where: { id: row.id }, data: { extra, updatedById: actor.id } });
    }
    await save([remise, ...items]);
    await logAction(actor, "Virement global à recevoir enregistré", `${remise.payeur} – ${formatDA(remise.montant)} – ${lignes.length} virement(s) – ${rows.length} facture(s) : ${rows.map((row) => row.numero || row.tiers).join(", ")}`);
    return ok({ id: remise.id });
  } catch (error) {
    console.error("[cheques] virement global impossible :", error);
    return fail("Le virement global n'a pas pu être enregistré.", "DATABASE");
  }
}

/** Données d'un règlement global à un fournisseur (chèque remis ou virement) qui couvre plusieurs factures. */
export interface NewSupplierSettlementInput {
  mode: "cheque" | "virement";
  /** Numéro du chèque (5 chiffres au moins) ou référence libre du virement. */
  numero: string;
  banque: string;
  /** Montant global, en DA : doit égaler la somme des factures cochées. */
  montant: number;
  /** Date de remise du chèque ou d'ordre du virement (AAAA-MM-JJ). */
  date: string;
  invoiceIds: string[];
}

/**
 * Enregistre un règlement global à un fournisseur : un chèque (ou un virement) pour plusieurs factures.
 * Les factures restent en attente ; dès que le débit apparaît sur le relevé (même numéro de chèque et même montant, ou même montant pour un virement),
 * le rapprochement propose toutes les factures du règlement d'un seul coup.
 */
export async function createSupplierSettlement(actor: AuthUser, input: NewSupplierSettlementInput): Promise<ActionResult<{ id: string }>> {
  const guard = requireAccess(actor, "FFOUR", "EDIT");
  if (!guard.success) return guard;
  try {
    if (input.mode === "cheque" && !chequeNumberKey(input.numero)) return fail("Le numéro du chèque doit comporter au moins 5 chiffres.", "VALIDATION");
    const items = await load();
    const key = chequeNumberKey(input.numero);
    if (input.mode === "cheque" && items.some((item) => item.status === "remise" && item.sens === "DEBIT" && item.mode !== "virement" && chequeNumberKey(item.numero) === key)) return fail("Ce chèque est déjà enregistré pour un règlement global.", "CONFLICT");
    const rows = await db.invoice.findMany({ where: { id: { in: input.invoiceIds } } });
    if (rows.length !== new Set(input.invoiceIds).size) return fail("Une des factures est introuvable.", "NOT_FOUND");
    const taken = new Set(items.filter((item) => item.status === "remise").flatMap((item) => item.invoiceIds));
    const bad = rows.find((row) => row.sens !== "DEBIT" || row.status !== "EN_ATTENTE" || row.payroll || taken.has(row.id) || (readExtra(row.extra).paiements ?? []).length > 0);
    if (bad) return fail(`La facture ${bad.numero || bad.tiers} n'est plus disponible (déjà réglée, déjà payée en partie ou déjà sur un autre règlement global).`, "CONFLICT");
    const amounts = rows.map((row) => decimalToNumber(row.montant));
    if (!remiseBalanced(input.montant, amounts)) {
      const gap = remiseGap(input.montant, amounts);
      return fail(`La somme des factures ne correspond pas au montant global : il ${gap > 0 ? "manque" : "y a en trop"} ${formatDA(Math.abs(gap))}.`, "VALIDATION");
    }
    const remise: ChequeRemise = { id: `cr-${crypto.randomUUID()}`, numero: input.numero.trim(), banque: input.banque.trim(), montant: input.montant, dateRemise: input.date, invoiceIds: rows.map((row) => row.id), status: "remise", by: actor.name, at: new Date().toISOString(), mode: input.mode, sens: "DEBIT" };
    for (const row of rows) {
      const extra = { ...extraObject(row.extra), chequeRemise: { id: remise.id, numero: remise.numero, banque: remise.banque, sens: "DEBIT" } } as Prisma.InputJsonObject;
      await db.invoice.update({ where: { id: row.id }, data: { extra, updatedById: actor.id } });
    }
    await save([remise, ...items]);
    await logAction(actor, input.mode === "cheque" ? "Règlement global par chèque enregistré" : "Règlement global par virement enregistré", `${input.mode === "cheque" ? "Chèque" : "Virement"} ${remise.numero} – ${formatDA(remise.montant)} – ${rows.length} facture(s) : ${rows.map((row) => `${row.tiers} ${row.numero}`.trim()).join(", ")}`);
    return ok({ id: remise.id });
  } catch (error) {
    console.error("[cheques] règlement global impossible :", error);
    return fail("Le règlement global n'a pas pu être enregistré.", "DATABASE");
  }
}

/** Retire un chèque de la remise (chèque rejeté ou saisi par erreur) : ses factures redeviennent libres. */
export async function cancelChequeRemise(actor: AuthUser, id: string): Promise<ActionResult<{ id: string }>> {
  try {
    const items = await load();
    const remise = items.find((item) => item.id === id);
    if (!remise) return fail("Chèque introuvable.", "NOT_FOUND");
    // Encaissement : accès aux factures clients ; règlement global à un fournisseur : accès aux factures fournisseurs.
    const guard = requireAccess(actor, remise.sens === "DEBIT" ? "FFOUR" : "FCLI", "EDIT");
    if (!guard.success) return guard;
    if (remise.status === "annule") return fail("Ce chèque est déjà retiré.", "CONFLICT");
    const rows = await db.invoice.findMany({ where: { id: { in: remise.invoiceIds } } });
    if (rows.length > 0 && rows.every((row) => row.status === "REGLE")) return fail("Ce chèque est déjà rapproché du relevé : ses factures sont réglées.", "CONFLICT");
    for (const row of rows) {
      const extra = extraObject(row.extra);
      delete extra.chequeRemise;
      await db.invoice.update({ where: { id: row.id }, data: { extra: extra as Prisma.InputJsonObject, updatedById: actor.id } });
    }
    remise.status = "annule";
    await save(items);
    await logAction(actor, remise.mode === "virement" ? "Virement global à recevoir retiré" : "Chèque retiré de la remise", `${remise.mode === "virement" ? `${remise.payeur ?? ""} ${remise.numero}`.trim() : `Chèque ${remise.numero}`} – ${formatDA(remise.montant)}`);
    return ok({ id });
  } catch (error) {
    console.error("[cheques] retrait impossible :", error);
    return fail("Le chèque n'a pas pu être retiré.", "DATABASE");
  }
}

/** Chèques en remise encore en attente, pour le rapprochement du relevé (usage interne). */
export async function loadActiveRemises(): Promise<RemiseLite[]> {
  const items = (await load()).filter((item) => item.status === "remise");
  return items.map((item) => ({ id: item.id, numero: item.numero, montant: item.montant, invoiceIds: item.invoiceIds, mode: item.mode, lignes: item.lignes, sens: item.sens }));
}
