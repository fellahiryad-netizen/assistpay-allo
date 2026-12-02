"use client";

import { Card } from "@/components/ui/card";
import { activitySplit, ageingBuckets, dataQuality, paretoPaid } from "@/features/provider-tracking/lib/analytics";
import { monthlySummary, type ProviderTrack, type TrackBank, type TrackEvent, type TrackInvoice } from "@/features/provider-tracking/lib/tracking";
import { cn } from "@/utils/cn";
import { formatDA } from "@/utils/format";

const SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

function Bar({ value, max, className }: Readonly<{ value: number; max: number; className: string }>): React.JSX.Element {
  return (
    <div className="h-2.5 w-full rounded bg-muted">
      <div className={cn("h-2.5 rounded", className)} style={{ width: `${max ? Math.max(value ? 2 : 0, Math.round((value / max) * 100)) : 0}%` }} />
    </div>
  );
}

/** Partie « analyse » du tableau de bord : évolution mensuelle, ancienneté des impayés, concentration, répartition par activité et qualité des données. */
export function TrackingAnalytics({ events, pending, tracks, bank, showBank, today, year }: Readonly<{ events: readonly TrackEvent[]; pending: readonly TrackInvoice[]; tracks: readonly ProviderTrack[]; bank: readonly TrackBank[]; showBank: boolean; today: string; year: number }>): React.JSX.Element {
  const summary = monthlySummary(events, pending, bank);
  const dated = summary.rows.filter((r) => r.key !== "inconnu");
  const rows = year ? dated : dated.slice(-12);
  const maxMonth = Math.max(1, ...rows.flatMap((r) => [r.amount, showBank ? r.bank : 0, r.due]));
  const ageing = ageingBuckets(pending, today);
  const maxAge = Math.max(1, ...ageing.map((a) => a.amount));
  const pareto = paretoPaid(tracks, 10);
  const split = activitySplit(events);
  const quality = dataQuality(events, pending, bank);
  const gap = Math.round((quality.bankAmount - summary.total.amount) * 100) / 100;

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{showBank ? "Payé, virements banque et en attente, mois par mois" : "Payé et en attente, mois par mois"}</h3>
          <div className="flex gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1"><i className="inline-block size-2.5 rounded-sm bg-primary" />Payé (factures)</span>
            {showBank ? <span className="inline-flex items-center gap-1"><i className="inline-block size-2.5 rounded-sm bg-muted-foreground/50" />Virements banque</span> : null}
            <span className="inline-flex items-center gap-1"><i className="inline-block size-2.5 rounded-sm bg-destructive/70" />En attente</span>
          </div>
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <div className="flex h-44 min-w-[520px] items-end gap-2" role="img" aria-label="Évolution mensuelle">
              {rows.map((r) => (
                <div key={r.key} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${r.label}\nPayé : ${formatDA(r.amount)}\nBanque : ${formatDA(r.bank)}\nEn attente : ${formatDA(r.due)}`}>
                  <div className="flex w-full flex-1 items-end justify-center gap-0.5">
                    {(showBank ? ([[r.amount, "bg-primary"], [r.bank, "bg-muted-foreground/50"], [r.due, "bg-destructive/70"]] as const) : ([[r.amount, "bg-primary"], [r.due, "bg-destructive/70"]] as const)).map(([v, c], i) => (
                      <div key={i} className={cn(showBank ? "w-1/3" : "w-1/2", "rounded-t", c)} style={{ height: `${Math.max(v ? 3 : 0, Math.round((v / maxMonth) * 100))}%` }} />
                    ))}
                  </div>
                  <span className="text-[10px] text-muted-foreground">{SHORT[Number(r.key.slice(5)) - 1]} {r.key.slice(2, 4)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Rien à afficher pour ces filtres.</p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-1 text-sm font-semibold">Ancienneté de ce qui reste à payer</h3>
          <p className="mb-3 text-xs text-muted-foreground">Le reste à payer, classé selon l&apos;âge de la facture.</p>
          <ul className="flex flex-col gap-2.5">
            {ageing.map((a, i) => (
              <li key={a.key} className="text-sm">
                <div className="mb-1 flex justify-between gap-2">
                  <span>{a.label}</span>
                  <span className="tabular-nums">{a.count ? `${formatDA(a.amount)} · ${a.count}` : "—"}</span>
                </div>
                <Bar value={a.amount} max={maxAge} className={i >= 3 && a.key !== "sans" ? "bg-destructive/70" : "bg-primary"} />
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-4">
          <h3 className="mb-1 text-sm font-semibold">Les 10 prestataires les plus payés</h3>
          <p className="mb-3 text-xs text-muted-foreground">
            {pareto.rows.length ? `Les ${pareto.rows.length} premiers représentent ${pareto.topShare.toLocaleString("fr-FR")} % des ${formatDA(pareto.total)} débloqués.` : "Aucun paiement sur cette période."}
          </p>
          <ol className="flex flex-col gap-2">
            {pareto.rows.map((p, i) => (
              <li key={p.tiers} className="text-sm">
                <div className="mb-1 flex justify-between gap-2">
                  <span className="min-w-0 truncate">{i + 1}. {p.tiers}</span>
                  <span className="shrink-0 tabular-nums">{formatDA(p.paid)} · {p.share.toLocaleString("fr-FR")} %</span>
                </div>
                <Bar value={p.paid} max={pareto.rows[0]?.paid ?? 1} className="bg-primary" />
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">Répartition par activité</h3>
          <div className="mb-3 flex h-4 w-full overflow-hidden rounded bg-muted" role="img" aria-label="Répartition par activité">
            {split.map((s, i) => (
              <div key={s.activity} className={i === 0 ? "bg-primary" : "bg-muted-foreground/50"} style={{ width: `${s.share}%` }} title={`${s.label} : ${s.share} %`} />
            ))}
          </div>
          <ul className="flex flex-col gap-1.5 text-sm">
            {split.map((s, i) => (
              <li key={s.activity} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2"><i className={cn("inline-block size-2.5 rounded-sm", i === 0 ? "bg-primary" : "bg-muted-foreground/50")} />{s.label}</span>
                <span className="tabular-nums">{formatDA(s.amount)} · {s.share.toLocaleString("fr-FR")} % · {s.count} paiement(s)</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">Qualité des données</h3>
          <ul className="flex flex-col gap-2 text-sm">
            <li className="flex justify-between gap-2"><span>Paiements avec une date exacte</span><span className="tabular-nums">{quality.datedShare.toLocaleString("fr-FR")} %</span></li>
            <li className="flex justify-between gap-2"><span>Mois déduit du lot de virement</span><span className="tabular-nums">{quality.monthDeduced}</span></li>
            <li className="flex justify-between gap-2"><span>Paiements sans date ni mois</span><span className={cn("tabular-nums", quality.noMonth > 0 && "font-semibold")}>{quality.noMonth}</span></li>
            <li className="flex justify-between gap-2"><span>Factures en attente sans date</span><span className="tabular-nums">{quality.pendingNoDate}{quality.pendingNoDate ? ` · ${formatDA(quality.pendingNoDateAmount)}` : ""}</span></li>
            {showBank ? <li className="flex justify-between gap-2"><span>Virements retrouvés au relevé</span><span className="tabular-nums">{quality.bankCount} · {formatDA(quality.bankAmount)}</span></li> : null}
            {showBank ? <li className="flex justify-between gap-2 border-t pt-2"><span>Écart relevé − payé (factures)</span><span className={cn("tabular-nums", gap !== 0 && "font-semibold")}>{formatDA(gap)}</span></li> : null}
          </ul>
          {showBank ? <p className="mt-2 text-xs text-muted-foreground">Un écart positif veut dire que des virements du relevé ne sont pas encore enregistrés comme paiement de facture.</p> : null}
        </Card>
      </div>
    </div>
  );
}
