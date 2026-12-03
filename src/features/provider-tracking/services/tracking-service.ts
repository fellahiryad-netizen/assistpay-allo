import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { activityOf, buildActivityHints } from "@/features/invoices/lib/activity";
import { remaining, toPayable, type PayableInvoice } from "@/features/invoices/services/invoice-balance";
import { canonicalNames, matchBankByAmount, matchBankToProviders, matchTransfersToProviders, paymentAmounts, type TrackBank, type TrackInvoice, type TrackActivity, type TrackPayment, type TrackTransfer } from "@/features/provider-tracking/lib/tracking";
import { readTransferLines } from "@/features/transfers/services/transfer-lines";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";
import { todayIso } from "@/utils/dates";

/** Données du tableau de bord « Suivi des paiements ». */
export interface TrackingData {
  invoices: TrackInvoice[];
  today: string;
  years: number[];
  /** Virements du relevé bancaire rattachés à chaque prestataire par son nom (clé : nom du prestataire). */
  bank: Record<string, TrackBank[]>;
  /** Vrai quand le profil a accès au relevé bancaire : sinon aucun virement n'est chargé ni affiché. */
  bankEnabled: boolean;
  /** Première et dernière date du relevé bancaire chargé. */
  bankFrom: string;
  bankTo: string;
  /** Virements des fichiers de virements rattachés à chaque prestataire (clé : nom du prestataire). */
  transfers: Record<string, TrackTransfer[]>;
  /** Vrai quand le profil a accès aux fichiers de virements. */
  transfersEnabled: boolean;
  /** Bénéficiaires des fichiers de virements sans facture rattachée : nom affiché, activité et totaux. */
  transferOnly: Array<{ name: string; activity: TrackActivity; montant: number; count: number; last: string }>;
  /** Nom de la personne connectée (signature des exports). */
  user: string;
}

const MODES: Readonly<Record<string, string>> = { VIREMENT: "Virement", CHEQUE: "Chèque", VERSEMENT: "Versement", AUTRE: "Autre" };
const dateOnly = (v: string | null | undefined): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

/** Paiements d'une facture déjà enregistrés : paiements partiels, règlement séparé débours / frais, ou règlement total à la date d'opération. */
function paymentsOf(invoice: PayableInvoice, rowMode: string | null, bank: { date: string; numero: string } | undefined, lotMonth: string): TrackPayment[] {
  const mode = rowMode ? (MODES[rowMode] ?? rowMode) : invoice.cheque ? "Chèque" : "";
  const ref = invoice.extra.refPaiement || invoice.cheque || bank?.numero || "";
  const settledOn = invoice.dateOperation ?? bank?.date ?? "";
  const approx = !settledOn && Boolean(lotMonth);
  const guess = approx ? { month: lotMonth, approx: true } : {};
  const partial = invoice.extra.paiements ?? [];
  if (partial.length) return partial.map((p) => ({ date: dateOnly(p.date), montant: p.montant, mode: p.type || "Paiement", ref: p.numero || ref }));
  const out: TrackPayment[] = [];
  const split = invoice.debours > 0 || invoice.frais > 0;
  if (split) {
    const reg = (flag: string | boolean | undefined): { done: boolean; date: string } => ({ done: Boolean(flag), date: typeof flag === "string" ? dateOnly(flag) : "" });
    const d = reg(invoice.extra.regDebours);
    const f = reg(invoice.extra.regFrais);
    if (d.done && invoice.debours > 0) out.push({ date: d.date || settledOn, ...(d.date ? {} : guess), montant: invoice.debours, mode: "Débours", ref });
    if (f.done && invoice.frais > 0) out.push({ date: f.date || settledOn, ...(f.date ? {} : guess), montant: invoice.frais, mode: "Frais de gestion", ref });
    if (out.length) return out;
  }
  if (invoice.status === "REGLE") return [{ date: settledOn, ...guess, montant: invoice.montant, mode: mode || (bank ? "Virement (relevé)" : ""), ref }];
  return [];
}

const FR_MONTHS: Readonly<Record<string, string>> = { janvier: "01", fevrier: "02", mars: "03", avril: "04", mai: "05", juin: "06", juillet: "07", aout: "08", septembre: "09", octobre: "10", novembre: "11", decembre: "12" };
const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/**
 * Mois de paiement des factures réglées sans date, déduit de leur lot de virement (`extra.virement.lots`).
 * Priorité : le mois des autres factures datées du même lot, puis le mois du lot dans les envois de virements. Lecture seule.
 */
async function lotMonthsOf(rows: ReadonlyArray<{ legacyId: string; status: string; dateOperation: Date | null; extra: unknown }>): Promise<Map<string, string>> {
  const lotOf = (extra: unknown): string => {
    const v = (extra as { virement?: { lots?: unknown } } | null)?.virement?.lots;
    return typeof v === "string" ? v : "";
  };
  const datedByLot = new Map<string, Map<string, number>>();
  const undated: Array<{ id: string; lot: string }> = [];
  for (const row of rows) {
    const lot = lotOf(row.extra);
    if (!lot || row.status !== "REGLE") continue;
    if (row.dateOperation) {
      const m = row.dateOperation.toISOString().slice(0, 7);
      const counts = datedByLot.get(plain(lot)) ?? new Map<string, number>();
      counts.set(m, (counts.get(m) ?? 0) + 1);
      datedByLot.set(plain(lot), counts);
    } else undated.push({ id: row.legacyId, lot });
  }
  const out = new Map<string, string>();
  if (!undated.length) return out;
  const batches = await db.transferBatch.findMany({ select: { ref: true, annee: true, mois: true } });
  const batchMonth = new Map<string, string>();
  for (const b of batches) {
    const mm = FR_MONTHS[plain(b.mois)];
    if (b.annee && mm) batchMonth.set(plain(b.ref), `${b.annee}-${mm}`);
  }
  for (const { id, lot } of undated) {
    const parts = lot.split("+").map(plain).filter(Boolean);
    const months = new Set<string>();
    for (const part of parts) {
      const counts = datedByLot.get(part);
      const top = counts ? [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] : undefined;
      const m = top ?? batchMonth.get(part);
      if (m) months.add(m);
    }
    if (months.size === 1) out.set(id, [...months][0] ?? "");
  }
  return out;
}

/** Factures fournisseurs de l'assistance routière et du BDG avec leurs paiements, pour le tableau de bord. Lecture seule. */
export async function loadTracking(actor: AuthUser): Promise<ActionResult<TrackingData>> {
  const guard = requireAccess(actor, "PREST");
  if (!guard.success) return guard;
  const supplier = requireAccess(actor, "FFOUR");
  if (!supplier.success) return supplier;
  try {
    const rows = await db.invoice.findMany({ where: { sens: "DEBIT", status: { not: "ANNULE" }, ...(can(actor, "RH") ? {} : { payroll: false }) } });
    // Factures réglées sans date de paiement : la date du relevé bancaire rapproché sert de repère (lecture seule, rien n'est modifié).
    const undated = rows.filter((row) => row.status === "REGLE" && !row.dateOperation).map((row) => row.legacyId);
    const bankBy = new Map<string, { date: string; numero: string }>();
    if (undated.length) {
      const allocations = await db.allocation.findMany({ where: { invoiceLegacyId: { in: undated } }, select: { invoiceLegacyId: true, line: { select: { date: true, numero: true } } } });
      for (const a of allocations) {
        const date = a.line.date.toISOString().slice(0, 10);
        const known = bankBy.get(a.invoiceLegacyId);
        if (!known || date > known.date) bankBy.set(a.invoiceLegacyId, { date, numero: a.line.numero });
      }
    }
    const canon = canonicalNames(rows.map((row) => row.tiers));
    const lotMonths = await lotMonthsOf(rows);
    const hints = buildActivityHints(rows.filter((row) => !row.payroll));
    const invoices: TrackInvoice[] = [];
    for (const row of rows) {
      if (row.payroll || /charges de personnel/i.test(row.categorie)) continue;
      const activity = activityOf({ categorie: row.categorie, extra: row.extra, nature: row.nature, tiers: row.tiers, libelle: row.libelle }, hints);
      if (activity === "autre") continue;
      const invoice = toPayable(row);
      const tiers = canon.get(row.tiers) ?? (invoice.tiers.trim() || "Sans nom");
      const reglee = invoice.status === "REGLE";
      invoices.push({
        id: invoice.legacyId || invoice.id,
        tiers,
        activity,
        numero: invoice.numero,
        libelle: invoice.libelle.slice(0, 120),
        date: invoice.dateFacture ?? invoice.dateOperation ?? "",
        montant: invoice.montant,
        reste: reglee ? 0 : remaining(invoice),
        reglee,
        payments: paymentsOf(invoice, row.mode, bankBy.get(row.legacyId), lotMonths.get(row.legacyId) ?? ""),
      });
    }
    const years = [...new Set([...invoices.flatMap((i) => [i.date, ...i.payments.map((p) => p.date)].map((d) => Number(d.slice(0, 4))).filter((y) => y > 2000)), ...(can(actor, "VIR") ? (await db.transferBatch.findMany({ select: { annee: true } })).map((b) => b.annee ?? 0) : [])].filter((y) => y > 2000))].sort((a, b) => b - a);
    // Le relevé bancaire n'est lu que pour les profils qui y ont accès ; le libellé brut ne part jamais au navigateur.
    const bankEnabled = can(actor, "RELEVE");
    const bank: Record<string, TrackBank[]> = {};
    let bankFrom = "";
    let bankTo = "";
    if (bankEnabled) {
      const lines = await db.bankStatementLine.findMany({ where: { sens: "DEBIT", status: { not: "IGNORE" } }, select: { id: true, date: true, montant: true, libelle: true }, orderBy: { date: "asc" } });
      const bankLines: TrackBank[] = lines.map((l) => ({ id: l.id, date: l.date.toISOString().slice(0, 10), montant: Math.abs(Number(l.montant)), libelle: l.libelle }));
      const names = [...new Set(invoices.map((i) => i.tiers))];
      const byName = matchBankToProviders(names, bankLines);
      const taken = new Set([...byName.values()].flatMap((l) => l.map((x) => x.id)));
      const providers = names.map((name) => ({ name, amounts: paymentAmounts(invoices.filter((i) => i.tiers === name).flatMap((i) => i.payments)) }));
      const byAmount = matchBankByAmount(providers, bankLines.filter((l) => !taken.has(l.id)));
      for (const name of names) {
        const list = [...(byName.get(name) ?? []), ...(byAmount.get(name) ?? [])].sort((a, b) => a.date.localeCompare(b.date));
        if (list.length) bank[name] = list.map((l) => ({ ...l, libelle: "" }));
      }
      bankFrom = bankLines[0]?.date ?? "";
      bankTo = bankLines.at(-1)?.date ?? "";
    }
    // Fichiers de virements : lots A (assistance) et B (BDG) validés, lignes crédit seulement. Ils peuvent contenir des paiements dont la facture n'est pas saisie.
    const transfersEnabled = can(actor, "VIR");
    const transfers: Record<string, TrackTransfer[]> = {};
    const transferOnly: TrackingData["transferOnly"] = [];
    if (transfersEnabled) {
      const batches = await db.transferBatch.findMany({ where: { status: "valide" }, select: { id: true, ref: true, type: true, annee: true, mois: true, lines: true } });
      const items: TrackTransfer[] = [];
      for (const batch of batches) {
        const mm = FR_MONTHS[plain(batch.mois)];
        if (!batch.annee || !mm) continue;
        const activity = batch.type === "A" ? "assistance" : batch.type === "B" ? "bdg" : "autre";
        for (const line of readTransferLines(batch.lines)) {
          if (line.sens !== "C" || line.montant <= 0) continue;
          items.push({ id: `${batch.id}:${line.row}`, month: `${batch.annee}-${mm}`, montant: line.montant, ref: batch.ref, activity, compte: line.compte, ville: line.adresse, nom: `${line.nom} ${line.prenom}`.trim() });
        }
      }
      const matched = matchTransfersToProviders([...new Set(invoices.map((i) => i.tiers))], items);
      for (const [name, list] of matched) transfers[name] = list;
      const used = new Set([...matched.values()].flat().map((t) => t.id));
      const groups = new Map<string, TrackTransfer[]>();
      for (const t of items) {
        if (used.has(t.id) || t.activity === "autre") continue;
        const k = `${t.activity}|${t.compte.trim() || t.nom.toLowerCase()}`;
        groups.set(k, [...(groups.get(k) ?? []), t]);
      }
      for (const list of groups.values()) {
        const first = list[0];
        if (!first) continue;
        const name = (first.ville.trim() ? `${first.nom} (${first.ville.trim()})` : first.nom).toUpperCase();
        const activity = first.activity === "bdg" ? "bdg" : "assistance";
        transfers[name] = [...(transfers[name] ?? []), ...list].sort((a, b) => a.month.localeCompare(b.month));
        transferOnly.push({ name, activity, montant: Math.round(list.reduce((s, t) => s + t.montant, 0) * 100) / 100, count: list.length, last: list.map((t) => t.month).sort().at(-1) ?? "" });
      }
      transferOnly.sort((a, b) => b.montant - a.montant);
    }
    return ok({ invoices, today: todayIso(), years, bank, bankEnabled, bankFrom, bankTo, transfers, transfersEnabled, transferOnly, user: actor.name });
  } catch (error) {
    console.error("[prestataires] suivi des paiements :", error);
    return fail("Le suivi des paiements n'a pas pu être lu.", "DATABASE");
  }
}
