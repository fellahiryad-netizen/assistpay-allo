import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { monthlySummary, paymentEvents, providerSummaryText, providerTracks, TRACK_LABELS, type TrackActivity } from "@/features/provider-tracking/lib/tracking";
import { loadTracking } from "@/features/provider-tracking/services/tracking-service";
import { writeTableWorkbook } from "@/lib/spreadsheet";
import { fail, ok, type ActionResult } from "@/types";

/** Classeur Excel de la fiche d'un prestataire : situation, paiements débloqués et factures en attente, signé du nom de la personne connectée. */
export async function exportProviderTracking(actor: AuthUser, query: { tiers: string; activity: TrackActivity | ""; year: number }): Promise<ActionResult<{ bytes: Uint8Array; name: string }>> {
  const guard = requireAccess(actor, "A_EXPORT", "EDIT");
  if (!guard.success) return guard;
  const data = await loadTracking(actor);
  if (!data.success) return data;
  const mine = data.data.invoices.filter((i) => i.tiers === query.tiers);
  const track = providerTracks(mine, { activity: query.activity, year: query.year, q: "" }, data.data.today)[0];
  if (!track) return fail("Aucune donnée pour ce prestataire.", "NOT_FOUND");
  try {
    const label = query.year ? String(query.year) : "toutes années";
    const events = paymentEvents(mine, { activity: query.activity, year: query.year });
    const pending = mine.filter((i) => !i.reglee && i.reste > 0 && (!query.year || i.date.startsWith(String(query.year)) || !i.date) && (!query.activity || i.activity === query.activity));
    const showBank = data.data.bankEnabled && !query.activity;
    const bank = !showBank ? [] : (data.data.bank[query.tiers] ?? []).filter((t) => !query.year || t.date.startsWith(String(query.year)));
    const summary = monthlySummary(events, pending, bank);
    const keep = <T,>(row: T[]): T[] => (showBank ? row : row.filter((_, i) => i !== 8 && i !== 9));
    const bytes = await writeTableWorkbook([
      { name: "Situation", header: ["Rubrique", "Valeur"], rows: [["Prestataire", track.tiers], ["Période", label], ["Édité par", data.data.user], ["Édité le", data.data.today.split("-").reverse().join("/")], ["Total débloqué (DA)", track.paid], ["Factures payées", track.paidCount], ["En attente (DA)", track.due], ["Factures en attente", track.dueCount], ["Résumé", providerSummaryText(track, label)]], widths: [26, 90] },
      { name: "Tableau par mois", header: keep(["Mois", "Payé (DA)", "Nb paiements", "Dernière facture payée", "Montant", "Date", "En attente (DA)", "Nb factures en attente", "Virements banque (DA)", "Nb virements", "Remarque"]), rows: [...summary.rows.map((m): Array<string | number | null> => keep([m.label, m.amount, m.count, m.last?.numero ?? "", m.last?.montant ?? null, m.last?.date ? m.last.date.split("-").reverse().join("/") : "", m.due, m.dueCount, m.bank, m.bankCount, m.approx ? "mois déduit du lot de virement" : ""])), keep(["TOTAL GLOBAL", summary.total.amount, summary.total.count, "", null, "", summary.total.due, summary.total.dueCount, summary.total.bank, summary.total.bankCount, `${summary.total.invoices} facture(s) payée(s)`])], widths: keep([22, 16, 14, 26, 16, 12, 16, 14, 18, 12, 34]), amountCols: showBank ? [1, 4, 6, 8] : [1, 4, 6] },
      { name: "Paiements débloqués", header: ["Date", "Facture", "Libellé", "Activité", "Montant payé", "Montant facture", "Mode", "Référence"], rows: events.map((e) => [(e.date ? e.date.split("-").reverse().join("/") : e.month ? `≈ ${e.month.slice(5)}/${e.month.slice(0, 4)}` : ""), e.numero, e.libelle, TRACK_LABELS[e.activity], e.montant, e.facture, e.mode, e.ref]), widths: [12, 20, 40, 20, 16, 16, 18, 22], amountCols: [4, 5], totalLabel: "TOTAL", sumCols: [4] },
      { name: "En attente", header: ["Date facture", "Facture", "Libellé", "Activité", "Reste à payer", "Montant facture"], rows: pending.map((i) => [i.date.split("-").reverse().join("/"), i.numero, i.libelle, TRACK_LABELS[i.activity], i.reste, i.montant]), widths: [12, 20, 40, 20, 16, 16], amountCols: [4, 5], totalLabel: "TOTAL", sumCols: [4] },
    ]);
    return ok({ bytes, name: `Suivi_paiements_${query.tiers.replace(/[^A-Za-z0-9]+/g, "_").slice(0, 40)}_${data.data.today}.xlsx` });
  } catch (error) {
    console.error("[prestataires] export suivi :", error);
    return fail("Le classeur n'a pas pu être créé.");
  }
}
