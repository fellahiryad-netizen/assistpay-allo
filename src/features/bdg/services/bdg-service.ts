import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import type { BdgQuery, SettlePartInput } from "@/features/bdg/schemas";
import type { BdgAmountHelp, BdgInvoiceDTO, BdgSummary } from "@/features/bdg/types";
import { findPartCombos, nearestParts, type ComboPart } from "@/features/statement/lib/smart-combo";
import { invoiceBranch } from "@/features/statement/services/statement-matching";
import { isSplit, paidSum, paymentOptions, remaining, settle, toPayable } from "@/features/invoices/services/invoice-balance";
import { writeExtra } from "@/features/invoices/services/invoice-extra";
import { logAction } from "@/features/journal/services/journal-service";
import { fail, ok, type ActionResult } from "@/types";
import { round2 } from "@/utils/amounts";
import { fromIsoDate } from "@/utils/dates";
import { formatDA } from "@/utils/format";

function dateOf(value: string | boolean | undefined): string | null {
  return typeof value === "string" && value ? value.slice(0, 10) : value === true ? "oui" : null;
}

type BdgRow = Prisma.InvoiceGetPayload<Record<string, never>>;

/** Montant HT lu dans le JSON `extra` (champ de l'ancienne version non modélisé), 0 s'il est absent. */
function extraAmount(extra: Prisma.JsonValue, key: string): number {
  if (typeof extra !== "object" || extra === null || Array.isArray(extra)) return 0;
  const value = Number((extra as Record<string, unknown>)[key]);
  return Number.isFinite(value) ? value : 0;
}

const centsOf = (value: number | null | undefined): number => Math.round((value ?? 0) * 100);

/**
 * Recherche intelligente par montant dans les factures BDG : « 2419948,30 », « 2 419 948 » ou « 2419948.3 » (espaces, virgule, « DA » acceptés).
 * 1) une facture dont un montant (total, débours, frais, global, HT, reste) tombe juste ;
 * 2) sinon les combinaisons de débours, de frais et de factures entières (même succursale d'abord, puis plusieurs succursales) ;
 * 3) sinon les montants les plus proches. Lecture seule.
 */
function amountSearch(rows: BdgRow[], raw: string): { ids: Set<string>; help: BdgAmountHelp | null } {
  const cleaned = raw.replace(/[\s\u00a0\u202f]/g, "").replace(/da$/i, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { ids: new Set(), help: null };
  const cents = Math.round(Number(cleaned) * 100);
  const lo = cents;
  const hi = cleaned.includes(".") ? cents : cents + 99;
  const inRange = (value: number): boolean => value > 0 && value >= lo - 1 && value <= hi + 1;
  const ids = new Set<string>();
  const parts: ComboPart[] = [];
  const byKey = new Map<string, { id: string; numero: string }>();
  for (const row of rows) {
    const invoice = toPayable(row);
    const values = [centsOf(invoice.montant), centsOf(invoice.debours), centsOf(invoice.frais), centsOf(invoice.montantGlobal), centsOf(extraAmount(row.extra, "deboursHT")), centsOf(extraAmount(row.extra, "fraisHT")), centsOf(remaining(invoice))];
    if (values.some(inRange)) ids.add(row.id);
    const branch = invoiceBranch(invoice);
    const base = { invoiceId: row.id, branch, tiers: invoice.tiers, date: invoice.dateFacture ?? "" };
    const add = (part: ComboPart["part"], amount: number): void => {
      if (amount <= 0) return;
      const key = `${row.id}:${part}`;
      byKey.set(key, { id: row.id, numero: invoice.numero });
      parts.push({ ...base, key, part, cents: centsOf(amount) });
    };
    if (isSplit(invoice)) {
      add("debours", invoice.debours);
      add("frais", invoice.frais);
    } else add("tout", invoice.montant);
  }
  if (ids.size > 0) return { ids, help: null };
  const combos = findPartCombos(parts, Math.round((lo + hi) / 2), { tolerance: Math.max(50, Math.round((hi - lo) / 2)), maxSize: 4, limit: 6 });
  for (const combo of combos) for (const part of combo.parts) ids.add(part.invoiceId);
  const near = combos.length ? [] : nearestParts(parts, Math.round((lo + hi) / 2), 0.02, 5);
  for (const entry of near) ids.add(entry.part.invoiceId);
  const label = (part: ComboPart): { id: string; numero: string; part: ComboPart["part"]; montant: number; succursale: string } => ({ id: part.invoiceId, numero: byKey.get(part.key)?.numero ?? "", part: part.part, montant: part.cents / 100, succursale: part.branch });
  return {
    ids,
    help: {
      combos: combos.map((combo) => ({ totalLabel: combo.totalCents / 100, sameBranch: combo.sameBranch, parts: combo.parts.map(label) })),
      near: near.map((entry) => ({ id: entry.part.invoiceId, numero: byKey.get(entry.part.key)?.numero ?? "", part: entry.part.part, montant: entry.part.cents / 100, ecart: entry.gapCents / 100 })),
    },
  };
}

/** Factures BDG (débours et frais de gestion) avec les montants restant à encaisser. */
export async function listBdg(actor: AuthUser, query: BdgQuery): Promise<ActionResult<{ items: BdgInvoiceDTO[]; summary: BdgSummary; categories: string[]; canEdit: boolean; amountHelp: BdgAmountHelp | null }>> {
  const guard = requireAccess(actor, "BDG");
  if (!guard.success) return guard;
  const allRows = await db.invoice.findMany({ where: { sens: "CREDIT", categorie: { contains: "BDG", mode: "insensitive" } }, orderBy: [{ annee: "desc" }, { dateFacture: "desc" }] });
  // Recherche par montant : total, débours, frais, montant global, montants HT et reste à payer ; sinon combinaisons (voir `amountSearch`).
  const search = query.m ? amountSearch(allRows, query.m) : null;
  const rows = search ? allRows.filter((row) => search.ids.has(row.id)) : allRows;
  const all = rows.map(toPayable);
  const categories = [...new Set(all.map((invoice) => invoice.categorie || "Sans catégorie"))].sort();
  const base = all.filter((invoice) => !query.categorie || (invoice.categorie || "Sans catégorie") === query.categorie);
  const open = base.filter((invoice) => invoice.status === "EN_ATTENTE");
  const splitOpen = open.filter(isSplit);
  const summary: BdgSummary = {
    deboursDue: round2(splitOpen.reduce((sum, invoice) => sum + (invoice.extra.regDebours ? 0 : invoice.debours), 0)),
    fraisDue: round2(splitOpen.reduce((sum, invoice) => sum + (invoice.extra.regFrais ? 0 : invoice.frais), 0)),
    unsplitAmount: round2(open.filter((invoice) => !isSplit(invoice)).reduce((sum, invoice) => sum + invoice.montant, 0)),
    unsplitCount: open.filter((invoice) => !isSplit(invoice)).length,
    partialCount: open.filter((invoice) => (isSplit(invoice) && (Boolean(invoice.extra.regDebours) || Boolean(invoice.extra.regFrais))) || (!isSplit(invoice) && paidSum(invoice) > 0)).length,
  };
  // Une recherche par montant porte sur toutes les factures, quel que soit leur état : le virement a pu les régler.
  const filtered = base.filter((invoice) => (search ? true : query.etat === "ouvert" ? invoice.status === "EN_ATTENTE" : query.etat === "tous" ? true : invoice.status === query.etat));
  return ok({
    items: filtered.slice(0, 300).map((invoice) => ({
      id: invoice.id,
      numero: invoice.numero,
      categorie: invoice.categorie,
      tiers: invoice.tiers,
      succursale: invoice.succursale,
      periode: rows.find((row) => row.id === invoice.id)?.periode ?? "",
      libelle: invoice.libelle,
      status: invoice.status,
      montant: invoice.montant,
      split: isSplit(invoice),
      debours: invoice.debours,
      frais: invoice.frais,
      factureDebours: invoice.extra.factureDebours ?? "",
      factureFrais: invoice.extra.factureFrais ?? "",
      regDebours: dateOf(invoice.extra.regDebours),
      regFrais: dateOf(invoice.extra.regFrais),
      remaining: remaining(invoice),
      partial: isSplit(invoice) && (Boolean(invoice.extra.regDebours) || Boolean(invoice.extra.regFrais)) && invoice.status === "EN_ATTENTE",
    })),
    summary,
    categories,
    canEdit: can(actor, "BDG", "EDIT") && can(actor, "FCLI", "EDIT"),
    amountHelp: search?.help ?? null,
  });
}

/** Règle les débours, les frais de gestion ou toute la facture BDG (la facture est soldée quand les deux le sont). */
export async function settleBdgPart(actor: AuthUser, input: SettlePartInput): Promise<ActionResult<{ settled: boolean }>> {
  const guard = requireAccess(actor, "BDG", "EDIT");
  if (!guard.success) return guard;
  const invoiceGuard = requireAccess(actor, "FCLI", "EDIT");
  if (!invoiceGuard.success) return invoiceGuard;
  const row = await db.invoice.findUnique({ where: { id: input.id } });
  if (!row) return fail("Facture introuvable.", "NOT_FOUND");
  const invoice = toPayable(row);
  if (!paymentOptions(invoice, new Set()).some((option) => option.part === input.part)) return fail("Cette partie est déjà réglée.", "CONFLICT");
  const change = settle(invoice, input.part, { date: input.date, mode: input.mode, numero: input.reference });
  await db.invoice.update({
    where: { id: row.id },
    data: { status: change.status, dateOperation: fromIsoDate(change.dateOperation), mode: change.mode, cheque: change.cheque, extra: writeExtra(change.extra), updatedById: actor.id },
  });
  const amount = input.part === "debours" ? invoice.debours : input.part === "frais" ? invoice.frais : remaining(invoice);
  await logAction(actor, input.part === "debours" ? "Débours BDG réglés" : input.part === "frais" ? "Frais de gestion BDG réglés" : "Règlement facture", `${invoice.numero || invoice.tiers} – ${formatDA(amount)}${change.status === "REGLE" ? " – facture soldée" : ""}`);
  return ok({ settled: change.status === "REGLE" });
}
