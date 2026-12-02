import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { activityOf, buildActivityHints } from "@/features/invoices/lib/activity";
import { remaining, toPayable, type PayableInvoice } from "@/features/invoices/services/invoice-balance";
import type { TrackInvoice, TrackPayment } from "@/features/provider-tracking/lib/tracking";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";
import { todayIso } from "@/utils/dates";

/** Données du tableau de bord « Suivi des paiements ». */
export interface TrackingData {
  invoices: TrackInvoice[];
  today: string;
  years: number[];
  /** Nom de la personne connectée (signature des exports). */
  user: string;
}

const MODES: Readonly<Record<string, string>> = { VIREMENT: "Virement", CHEQUE: "Chèque", VERSEMENT: "Versement", AUTRE: "Autre" };
const dateOnly = (v: string | null | undefined): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

/** Paiements d'une facture déjà enregistrés : paiements partiels, règlement séparé débours / frais, ou règlement total à la date d'opération. */
function paymentsOf(invoice: PayableInvoice, rowMode: string | null, bank: { date: string; numero: string } | undefined): TrackPayment[] {
  const mode = rowMode ? (MODES[rowMode] ?? rowMode) : invoice.cheque ? "Chèque" : "";
  const ref = invoice.extra.refPaiement || invoice.cheque || bank?.numero || "";
  const settledOn = invoice.dateOperation ?? bank?.date ?? "";
  const partial = invoice.extra.paiements ?? [];
  if (partial.length) return partial.map((p) => ({ date: dateOnly(p.date), montant: p.montant, mode: p.type || "Paiement", ref: p.numero || ref }));
  const out: TrackPayment[] = [];
  const split = invoice.debours > 0 || invoice.frais > 0;
  if (split) {
    const reg = (flag: string | boolean | undefined): { done: boolean; date: string } => ({ done: Boolean(flag), date: typeof flag === "string" ? dateOnly(flag) : "" });
    const d = reg(invoice.extra.regDebours);
    const f = reg(invoice.extra.regFrais);
    if (d.done && invoice.debours > 0) out.push({ date: d.date || settledOn, montant: invoice.debours, mode: "Débours", ref });
    if (f.done && invoice.frais > 0) out.push({ date: f.date || settledOn, montant: invoice.frais, mode: "Frais de gestion", ref });
    if (out.length) return out;
  }
  if (invoice.status === "REGLE") return [{ date: settledOn, montant: invoice.montant, mode: mode || (bank ? "Virement (relevé)" : ""), ref }];
  return [];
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
    const hints = buildActivityHints(rows.filter((row) => !row.payroll));
    const invoices: TrackInvoice[] = [];
    for (const row of rows) {
      if (row.payroll || /charges de personnel/i.test(row.categorie)) continue;
      const activity = activityOf({ categorie: row.categorie, extra: row.extra, nature: row.nature, tiers: row.tiers, libelle: row.libelle }, hints);
      if (activity === "autre") continue;
      const invoice = toPayable(row);
      const tiers = invoice.tiers.trim() || "Sans nom";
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
        payments: paymentsOf(invoice, row.mode, bankBy.get(row.legacyId)),
      });
    }
    const years = [...new Set(invoices.flatMap((i) => [i.date, ...i.payments.map((p) => p.date)].map((d) => Number(d.slice(0, 4))).filter((y) => y > 2000)))].sort((a, b) => b - a);
    return ok({ invoices, today: todayIso(), years, user: actor.name });
  } catch (error) {
    console.error("[prestataires] suivi des paiements :", error);
    return fail("Le suivi des paiements n'a pas pu être lu.", "DATABASE");
  }
}
