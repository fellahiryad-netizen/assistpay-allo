"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { TrackingAnalytics } from "@/features/provider-tracking/components/tracking-analytics";
import { monthlySummary, monthOfPayment, paymentEvents, providerSummaryText, providerTracks, trackTotals, TRACK_LABELS, type ProviderTrack, type TrackActivity } from "@/features/provider-tracking/lib/tracking";
import type { TrackingData } from "@/features/provider-tracking/services/tracking-service";
import { cn } from "@/utils/cn";
import { formatDA, formatDate } from "@/utils/format";

type SortKey = "due" | "paid" | "nom" | "ancien" | "dernier";
const SORTS: ReadonlyArray<[SortKey, string]> = [["due", "Reste à payer"], ["paid", "Débloqué"], ["ancien", "Plus ancienne en attente"], ["dernier", "Dernier paiement"], ["nom", "Nom"]];
const chip = "rounded-full border px-3 py-1 text-sm transition-colors";

function Kpi({ label, value, hint, tone }: Readonly<{ label: string; value: string; hint?: string; tone?: "warn" | "ok" }>): React.JSX.Element {
  return (
    <div className="rounded-lg border bg-card p-4">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className={cn("block text-xl font-bold tabular-nums", tone === "warn" && "text-destructive")}>{value}</span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** Tableau de bord du suivi des paiements : indicateurs, courbe mensuelle, liste des prestataires et fiche détaillée. */
export function TrackingDashboard({ data, canExport }: Readonly<{ data: TrackingData; canExport: boolean }>): React.JSX.Element {
  const [activity, setActivity] = useState<TrackActivity | "">("");
  const [year, setYear] = useState(0);
  const [q, setQ] = useState("");
  const [onlyDue, setOnlyDue] = useState(false);
  const [sort, setSort] = useState<SortKey>("due");
  const [selected, setSelected] = useState("");
  const [copied, setCopied] = useState(false);

  const filter = useMemo(() => ({ activity, year, q }), [activity, year, q]);
  const all = useMemo(() => providerTracks(data.invoices, filter, data.today), [data, filter]);
  const tracks = useMemo(() => {
    const list = onlyDue ? all.filter((t) => t.due > 0) : [...all];
    const last = (t: ProviderTrack): string => (t.lastPayment ? t.lastPayment.date || t.lastPayment.month || "" : "");
    if (sort === "paid") list.sort((a, b) => b.paid - a.paid);
    else if (sort === "nom") list.sort((a, b) => a.tiers.localeCompare(b.tiers, "fr"));
    else if (sort === "ancien") list.sort((a, b) => b.oldestDays - a.oldestDays || b.due - a.due);
    else if (sort === "dernier") list.sort((a, b) => last(b).localeCompare(last(a)));
    return list;
  }, [all, onlyDue, sort]);
  const totals = useMemo(() => trackTotals(all), [all]);
  const events = useMemo(() => paymentEvents(data.invoices.filter((i) => all.some((t) => t.tiers === i.tiers)), { activity, year }), [data, all, activity, year]);
  const yearLabel = year ? String(year) : "toutes années";

  const sel = all.find((t) => t.tiers === selected) ?? null;
  const selInvoices = sel ? data.invoices.filter((i) => i.tiers === sel.tiers && (!activity || i.activity === activity)) : [];
  const selEvents = sel ? paymentEvents(selInvoices, { activity, year }) : [];
  const selPending = selInvoices.filter((i) => !i.reglee && i.reste > 0 && (!year || i.date.startsWith(String(year)) || !i.date)).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const showBank = data.bankEnabled && !activity;
  const selBank = sel && showBank ? (data.bank[sel.tiers] ?? []).filter((t) => !year || t.date.startsWith(String(year))) : [];
  const showTransfers = data.transfersEnabled;
  const selTransfers = sel && showTransfers ? (data.transfers[sel.tiers] ?? []).filter((t) => t.activity !== "autre" && (!activity || t.activity === activity) && (!year || t.month.startsWith(String(year)))) : [];
  const selMonths = monthlySummary(selEvents, selPending, selBank, selTransfers);
  const exportHref = sel ? `/api/prestataires/suivi?${new URLSearchParams({ tiers: sel.tiers, ...(activity ? { activite: activity } : {}), ...(year ? { annee: String(year) } : {}) }).toString()}` : "";
  const lastAll = events[0] ?? null;
  const names = new Set(all.map((t) => t.tiers));
  const pendingAll = data.invoices.filter((i) => names.has(i.tiers) && (!activity || i.activity === activity) && !i.reglee && i.reste > 0 && (!year || !i.date || i.date.startsWith(String(year))));
  const bankAll = !showBank ? [] : Object.entries(data.bank).filter(([n]) => names.has(n)).flatMap(([, l]) => l).filter((t) => !year || t.date.startsWith(String(year)));

  async function copy(): Promise<void> {
    if (!sel) return;
    try {
      await navigator.clipboard.writeText(providerSummaryText(sel, yearLabel));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex gap-1" role="group" aria-label="Activité">
            {([["", "Toutes"], ["assistance", "Assistance routière"], ["bdg", "BDG"]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={activity === key} onClick={() => setActivity(key)} className={cn(chip, activity === key && "bg-primary text-primary-foreground")}>
                {label}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-xs">
            Année
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-9 rounded-md border bg-background px-2 text-sm">
              <option value={0}>Toutes</option>
              {data.years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Prestataire
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un nom…" className="h-9 w-56 rounded-md border bg-background px-3 text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Trier par
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="h-9 rounded-md border bg-background px-2 text-sm">
              {SORTS.map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </label>
          <label className="inline-flex h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} /> Seulement ceux avec un reste à payer
          </label>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Débloqué (${yearLabel})`} value={formatDA(totals.paid)} hint={`${totals.paidCount} facture(s) payée(s)`} tone="ok" />
        <Kpi label="En attente de paiement" value={formatDA(totals.due)} hint={`${totals.dueCount} facture(s)`} tone={totals.due > 0 ? "warn" : undefined} />
        <Kpi label="Prestataires" value={String(totals.providers)} hint={`${totals.withDue} avec un reste à payer`} />
        <Kpi label="Dernier paiement" value={lastAll ? formatDA(lastAll.montant) : "—"} hint={lastAll ? `${lastAll.tiers} · ${lastAll.numero || "sans n°"} · ${formatDate(lastAll.date) || "date inconnue"}` : "aucun"} />
      </div>

      <TrackingAnalytics events={events} pending={pendingAll} tracks={all} bank={bankAll} showBank={showBank} today={data.today} year={year} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_36rem]">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="bg-muted/50 text-left text-xs">
                <th className="px-3 py-2">Prestataire</th>
                <th className="px-3 py-2 text-right">Débloqué</th>
                <th className="px-3 py-2">Dernier paiement</th>
                <th className="px-3 py-2 text-right">En attente</th>
                <th className="px-3 py-2">Dernière facture en attente</th>
              </tr>
            </thead>
            <tbody>
              {tracks.length ? (
                tracks.map((t) => (
                  <tr key={t.tiers} onClick={() => setSelected(t.tiers)} className={cn("cursor-pointer border-t align-top hover:bg-muted/40", selected === t.tiers && "bg-muted/60")}>
                    <td className="px-3 py-2">
                      <span className="font-medium">{t.tiers}</span>
                      <span className="block text-xs text-muted-foreground">{t.activities.map((a) => TRACK_LABELS[a]).join(" · ")}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatDA(t.paid)}
                      <span className="block text-xs text-muted-foreground">{t.paidCount} facture(s)</span>
                    </td>
                    <td className="px-3 py-2">
                      {t.lastPayment ? (
                        <>
                          <span className="tabular-nums">{formatDA(t.lastPayment.montant)}</span>
                          <span className="block text-xs text-muted-foreground">{t.lastPayment.numero || "sans n°"} · {formatDate(t.lastPayment.date) || "date inconnue"}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", t.due > 0 && "font-semibold")}>
                      {t.due > 0 ? formatDA(t.due) : "—"}
                      {t.dueCount ? <span className={cn("block text-xs font-normal", t.oldestDays > 60 ? "text-destructive" : "text-muted-foreground")}>{t.dueCount} facture(s), la plus ancienne {t.oldestDays} j</span> : null}
                    </td>
                    <td className="px-3 py-2">
                      {t.lastPending ? (
                        <>
                          <span className="tabular-nums">{formatDA(t.lastPending.reste)}</span>
                          <span className="block text-xs text-muted-foreground">{t.lastPending.numero || "sans n°"} · {formatDate(t.lastPending.date) || "date inconnue"}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Rien en attente</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">Aucun prestataire ne correspond à ces filtres.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <aside className="sticky top-4 flex flex-col gap-3 rounded-lg border bg-card p-4">
          {sel ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{sel.tiers}</h3>
                  <p className="text-xs text-muted-foreground">Fiche prestataire · {yearLabel}</p>
                </div>
                <button type="button" onClick={() => setSelected("")} className="text-xs text-muted-foreground hover:underline">Fermer</button>
              </div>
              <p className="whitespace-pre-line rounded-md bg-muted/50 p-3 text-sm">{providerSummaryText(sel, yearLabel)}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void copy()} className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">{copied ? "Copié ✓" : "Copier le résumé"}</button>
                {canExport ? <a href={exportHref} className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">Exporter en Excel</a> : null}
                <Link href={`/factures?sens=DEBIT&q=${encodeURIComponent(sel.tiers)}`} className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">Ses factures</Link>
              </div>
              <div>
                <h4 className="text-sm font-semibold">Tableau par mois</h4>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="py-1 font-medium">Mois</th>
                        <th className="py-1 text-right font-medium">Payé</th>
                        <th className="py-1 pl-3 font-medium">Dernière facture payée</th>
                        <th className="py-1 text-right font-medium">En attente</th>
                        {showTransfers ? <th className="py-1 pl-3 text-right font-medium">Virements (fichiers)</th> : null}
                        {showBank ? <th className="py-1 pl-3 text-right font-medium">Virements banque</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {selMonths.rows.length ? (
                        selMonths.rows.map((m) => (
                          <tr key={m.key} className="border-t align-top">
                            <td className="py-1.5">{m.approx ? "≈ " : ""}{m.label}</td>
                            <td className="py-1.5 text-right tabular-nums">
                              {m.amount ? formatDA(m.amount) : "—"}
                              {m.count ? <span className="block text-xs text-muted-foreground">{m.count} paiement(s)</span> : null}
                            </td>
                            <td className="py-1.5 pl-3">
                              {m.last ? (
                                <>
                                  <span className="tabular-nums">{formatDA(m.last.montant)}</span>
                                  <span className="block text-xs text-muted-foreground">{m.last.numero || "sans n°"} · {formatDate(m.last.date) || "mois déduit"}</span>
                                </>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className={cn("py-1.5 text-right tabular-nums", m.due > 0 && "font-medium")}>
                              {m.due > 0 ? formatDA(m.due) : "—"}
                              {m.dueCount ? <span className="block text-xs font-normal text-muted-foreground">{m.dueCount} facture(s)</span> : null}
                            </td>
                            {showTransfers ? (
                            <td className="py-1.5 pl-3 text-right tabular-nums">
                              {m.transfer ? formatDA(m.transfer) : "—"}
                              {m.transferCount ? <span className="block text-xs text-muted-foreground">{m.transferCount} virement(s)</span> : null}
                            </td>
                            ) : null}
                            {showBank ? (
                            <td className="py-1.5 pl-3 text-right tabular-nums">
                              {m.bank ? formatDA(m.bank) : "—"}
                              {m.bankCount ? <span className="block text-xs text-muted-foreground">{m.bankCount} virement(s)</span> : null}
                            </td>
                            ) : null}
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={4 + (showBank ? 1 : 0) + (showTransfers ? 1 : 0)} className="py-2 text-muted-foreground">Aucun paiement ni facture en attente sur cette période.</td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 font-semibold">
                        <td className="py-1.5">Total global</td>
                        <td className="py-1.5 text-right tabular-nums">
                          {formatDA(selMonths.total.amount)}
                          <span className="block text-xs font-normal text-muted-foreground">{selMonths.total.invoices} facture(s) payée(s)</span>
                        </td>
                        <td className="py-1.5 pl-3 text-xs font-normal text-muted-foreground">{sel.lastPayment ? `${sel.lastPayment.numero || "sans n°"} · ${formatDate(sel.lastPayment.date) || "mois déduit"}` : ""}</td>
                        <td className="py-1.5 text-right tabular-nums">
                          {formatDA(selMonths.total.due)}
                          <span className="block text-xs font-normal text-muted-foreground">{selMonths.total.dueCount} facture(s)</span>
                        </td>
                        {showTransfers ? (
                        <td className="py-1.5 pl-3 text-right tabular-nums">
                          {formatDA(selMonths.total.transfer)}
                          <span className="block text-xs font-normal text-muted-foreground">{selMonths.total.transferCount} virement(s)</span>
                        </td>
                        ) : null}
                        {showBank ? (
                        <td className="py-1.5 pl-3 text-right tabular-nums">
                          {formatDA(selMonths.total.bank)}
                          <span className="block text-xs font-normal text-muted-foreground">{selMonths.total.bankCount} virement(s)</span>
                        </td>
                        ) : null}
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {selMonths.rows.some((m) => m.approx > 0) ? <p className="mt-1 text-xs text-muted-foreground">≈ : mois déduit du lot de virement (date exacte non saisie sur la facture). Les « en attente » sont rangés par mois de facture.</p> : null}
                {showTransfers ? <p className="mt-1 text-xs text-muted-foreground">« Virements (fichiers) » : paiements présents dans les fichiers de virements importés, classés par mois du lot et rattachés au prestataire par son nom (et sa ville). Ils peuvent dépasser le « Payé » si la facture n&apos;est pas saisie.</p> : null}
                {showBank ? <p className="mt-1 text-xs text-muted-foreground">« Virements banque » : virements retrouvés sur le relevé bancaire à partir du nom du prestataire{data.bankFrom ? ` (relevé chargé du ${formatDate(data.bankFrom)} au ${formatDate(data.bankTo)})` : ""}. Quand le nom du bénéficiaire est absent ou mal écrit, le virement est rattaché par son montant (au moins 20 000 DA, un seul prestataire possible). Ils peuvent dépasser le « Payé » si une facture n'est pas encore enregistrée dans le CRM.</p> : <p className="mt-1 text-xs text-muted-foreground">{data.bankEnabled ? "Les virements du relevé ne se découpent pas par activité : ils sont masqués quand un filtre d'activité est choisi." : ""}</p>}
              </div>
              <details open>
                <summary className="cursor-pointer text-sm font-semibold">Historique des paiements ({selEvents.length})</summary>
                <ul className="mt-2 max-h-72 divide-y overflow-y-auto text-sm">
                  {selEvents.length ? (
                    selEvents.map((e, i) => (
                      <li key={`${e.invoiceId}-${i}`} className="flex items-start justify-between gap-2 py-1.5">
                        <span>
                          <span className="block">{e.numero || "sans n°"}</span>
                          <span className="block text-xs text-muted-foreground">{formatDate(e.date) || (monthOfPayment(e) ? `≈ ${monthOfPayment(e).slice(5)}/${monthOfPayment(e).slice(0, 4)}` : "date inconnue")}{e.mode ? ` · ${e.mode}` : ""}{e.ref ? ` · ${e.ref}` : ""}</span>
                        </span>
                        <span className="tabular-nums">{formatDA(e.montant)}</span>
                      </li>
                    ))
                  ) : (
                    <li className="py-2 text-muted-foreground">Aucun paiement sur cette période.</li>
                  )}
                </ul>
              </details>
              <details open>
                <summary className="cursor-pointer text-sm font-semibold">Factures en attente ({selPending.length})</summary>
                <ul className="mt-2 max-h-60 divide-y overflow-y-auto text-sm">
                  {selPending.length ? (
                    selPending.map((i) => (
                      <li key={i.id} className="flex items-start justify-between gap-2 py-1.5">
                        <span>
                          <span className="block">{i.numero || "sans n°"}</span>
                          <span className="block text-xs text-muted-foreground">{formatDate(i.date) || "date inconnue"}{i.libelle ? ` · ${i.libelle}` : ""}</span>
                        </span>
                        <span className="tabular-nums font-medium">{formatDA(i.reste)}</span>
                      </li>
                    ))
                  ) : (
                    <li className="py-2 text-muted-foreground">Rien en attente.</li>
                  )}
                </ul>
              </details>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Cliquez sur un prestataire pour voir sa fiche : ce qui a été débloqué pour lui, la dernière facture payée et ce qui reste en attente. Le bouton « Copier le résumé » donne le texte à lui dire ou à lui envoyer.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
