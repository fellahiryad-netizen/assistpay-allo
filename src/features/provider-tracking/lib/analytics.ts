import { daysSince, TRACK_LABELS, type ProviderTrack, type TrackActivity, type TrackBank, type TrackEvent, type TrackInvoice } from "@/features/provider-tracking/lib/tracking";

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** Tranche d'ancienneté des factures en attente. */
export interface AgeBucket {
  key: string;
  label: string;
  count: number;
  amount: number;
}

const TRANCHES: ReadonlyArray<{ key: string; label: string; max: number }> = [
  { key: "30", label: "0 à 30 jours", max: 30 },
  { key: "60", label: "31 à 60 jours", max: 60 },
  { key: "90", label: "61 à 90 jours", max: 90 },
  { key: "180", label: "91 à 180 jours", max: 180 },
  { key: "plus", label: "Plus de 180 jours", max: Infinity },
];

/** Répartit le reste à payer par ancienneté de la facture ; les factures sans date forment une tranche à part. */
export function ageingBuckets(pending: readonly TrackInvoice[], today: string): AgeBucket[] {
  const out: AgeBucket[] = [...TRANCHES.map((t) => ({ key: t.key, label: t.label, count: 0, amount: 0 })), { key: "sans", label: "Sans date", count: 0, amount: 0 }];
  for (const inv of pending) {
    if (!(inv.reste > 0)) continue;
    const bucket = inv.date ? out[TRANCHES.findIndex((t) => daysSince(inv.date, today) <= t.max)] : out[out.length - 1];
    if (!bucket) continue;
    bucket.count += 1;
    bucket.amount = r2(bucket.amount + inv.reste);
  }
  return out;
}

/** Ligne du classement des prestataires par montant débloqué. */
export interface ParetoRow {
  tiers: string;
  paid: number;
  /** Part du total débloqué (0 à 100). */
  share: number;
  /** Part cumulée (0 à 100). */
  cumulative: number;
}

/** Les `top` prestataires les plus payés, avec leur part du total et la part cumulée (concentration). */
export function paretoPaid(tracks: readonly ProviderTrack[], top = 10): { rows: ParetoRow[]; topShare: number; total: number } {
  const sorted = tracks.filter((t) => t.paid > 0).sort((a, b) => b.paid - a.paid);
  const total = r2(sorted.reduce((s, t) => s + t.paid, 0));
  let acc = 0;
  const rows = sorted.slice(0, top).map((t) => {
    acc += t.paid;
    return { tiers: t.tiers, paid: t.paid, share: total ? Math.round((t.paid / total) * 1000) / 10 : 0, cumulative: total ? Math.round((acc / total) * 1000) / 10 : 0 };
  });
  return { rows, topShare: rows.at(-1)?.cumulative ?? 0, total };
}

/** Part de chaque activité dans les paiements débloqués. */
export function activitySplit(events: readonly TrackEvent[]): Array<{ activity: TrackActivity; label: string; amount: number; count: number; share: number }> {
  const total = events.reduce((s, e) => s + e.montant, 0);
  return (["assistance", "bdg"] as const).map((activity) => {
    const list = events.filter((e) => e.activity === activity);
    const amount = r2(list.reduce((s, e) => s + e.montant, 0));
    return { activity, label: TRACK_LABELS[activity], amount, count: list.length, share: total ? Math.round((amount / total) * 1000) / 10 : 0 };
  });
}

/** Points de vigilance sur la qualité des données : ce qui manque pour que le suivi soit complet. */
export interface DataQuality {
  payments: number;
  /** Paiements sans date exacte, dont le mois est déduit d'un lot. */
  monthDeduced: number;
  /** Paiements sans date ni mois. */
  noMonth: number;
  /** Factures en attente sans date. */
  pendingNoDate: number;
  pendingNoDateAmount: number;
  /** Virements du relevé bancaire rattachés à un prestataire, et leur total. */
  bankCount: number;
  bankAmount: number;
  /** Part des paiements datés précisément (0 à 100). */
  datedShare: number;
}

/** Calcule les indicateurs de qualité des données du suivi. */
export function dataQuality(events: readonly TrackEvent[], pending: readonly TrackInvoice[], bank: readonly TrackBank[]): DataQuality {
  const monthDeduced = events.filter((e) => !e.date && e.month).length;
  const noMonth = events.filter((e) => !e.date && !e.month).length;
  const noDate = pending.filter((i) => !i.date && i.reste > 0);
  return {
    payments: events.length,
    monthDeduced,
    noMonth,
    pendingNoDate: noDate.length,
    pendingNoDateAmount: r2(noDate.reduce((s, i) => s + i.reste, 0)),
    bankCount: bank.length,
    bankAmount: r2(bank.reduce((s, b) => s + b.montant, 0)),
    datedShare: events.length ? Math.round(((events.length - monthDeduced - noMonth) / events.length) * 1000) / 10 : 100,
  };
}
