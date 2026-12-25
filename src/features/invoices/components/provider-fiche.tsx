import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { monthOfPayment, monthlySummary, paymentEvents, TRACK_LABELS, type MonthRow, type TrackActivity } from "@/features/provider-tracking/lib/tracking";
import type { TrackingData } from "@/features/provider-tracking/services/tracking-service";
import { cn } from "@/utils/cn";
import { formatDA, formatDate } from "@/utils/format";
import { withBasePath } from "@/lib/base-path";

const MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/** Propriétés de la fiche d'un prestataire. */
export interface ProviderFicheProps {
  tiers: string;
  activity: TrackActivity;
  /** Année affichée (janvier à décembre) ; 0 = tout l'historique, mois par mois. */
  year: number;
  data: TrackingData;
  canExport: boolean;
  /** Lien vers la fiche pour une autre année (0 = tout l'historique). */
  yearHref: (year: number) => string;
  /** Lien de retour vers la liste des prestataires. */
  backHref: string;
}

function emptyRow(year: number, month: number): MonthRow {
  const key = `${year}-${String(month).padStart(2, "0")}`;
  return { key, label: `${MOIS[month - 1]} ${year}`, count: 0, amount: 0, approx: 0, last: null, due: 0, dueCount: 0, bank: 0, bankCount: 0, transfer: 0, transferCount: 0 };
}

/** Fiche d'un prestataire : tableau de janvier à décembre (payé, dernière facture payée, en attente), historique des paiements et factures en attente. */
export function ProviderFiche({ tiers, activity, year, data, canExport, yearHref, backHref }: Readonly<ProviderFicheProps>): React.JSX.Element {
  const key = tiers.trim().toLowerCase();
  const invoices = data.invoices.filter((invoice) => invoice.tiers.trim().toLowerCase() === key && invoice.activity === activity);
  const events = paymentEvents(invoices, { activity, year });
  const pending = invoices.filter((invoice) => !invoice.reglee && invoice.reste > 0 && (!year || !invoice.date || invoice.date.startsWith(String(year)))).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const bankName = Object.keys(data.bank).find((name) => name.trim().toLowerCase() === key);
  const showBank = data.bankEnabled;
  const bank = showBank && bankName ? (data.bank[bankName] ?? []).filter((line) => !year || line.date.startsWith(String(year))) : [];
  const showTransfers = data.transfersEnabled;
  const transferName = Object.keys(data.transfers).find((name) => name.trim().toLowerCase() === key);
  const transfers = showTransfers && transferName ? (data.transfers[transferName] ?? []).filter((t) => t.activity === activity && (!year || t.month.startsWith(String(year)))) : [];
  const summary = monthlySummary(events, pending, bank, transfers);
  const rows: MonthRow[] = year
    ? [...Array.from({ length: 12 }, (_, index) => summary.rows.find((row) => row.key === `${year}-${String(index + 1).padStart(2, "0")}`) ?? emptyRow(year, index + 1)), ...summary.rows.filter((row) => row.key === "inconnu")]
    : summary.rows;
  const allYears = [...new Set([...data.years, Number(data.today.slice(0, 4))])].sort((a, b) => b - a);
  const lastEvent = paymentEvents(invoices, { activity, year: 0 })[0] ?? null;
  const exportHref = `/api/prestataires/suivi?${new URLSearchParams({ tiers, activite: activity, ...(year ? { annee: String(year) } : {}) }).toString()}`;
  const cols = 4 + (showBank ? 1 : 0) + (showTransfers ? 1 : 0);
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label={`Fiche de ${tiers}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={backHref} className="text-sm text-muted-foreground hover:underline">
            ← Retour à la liste {TRACK_LABELS[activity].toLowerCase()}
          </Link>
          <h2 className="mt-1 text-xl font-semibold">{tiers}</h2>
          <p className="text-sm text-muted-foreground">{lastEvent ? `Dernier paiement : ${formatDA(lastEvent.montant)} · ${lastEvent.numero || "sans n°"} · ${formatDate(lastEvent.date) || "mois déduit"}` : "Aucun paiement enregistré."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/factures?sens=DEBIT&q=${encodeURIComponent(tiers)}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
            Ses factures
          </Link>
          {canExport ? (
            <a href={withBasePath(exportHref)} className={buttonVariants({ size: "sm", variant: "outline" })}>
              Exporter en Excel
            </a>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Année">
        {allYears.map((value) => (
          <Link key={value} href={yearHref(value)} aria-current={year === value ? "true" : undefined} className={buttonVariants({ size: "sm", variant: year === value ? "default" : "outline" })}>
            {value}
          </Link>
        ))}
        <Link href={yearHref(0)} aria-current={year === 0 ? "true" : undefined} className={buttonVariants({ size: "sm", variant: year === 0 ? "default" : "outline" })}>
          Tout l&apos;historique
        </Link>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mois</TableHead>
              <TableHead className="text-right">Payé</TableHead>
              <TableHead>Dernière facture payée</TableHead>
              <TableHead className="text-right">En attente</TableHead>
              {showTransfers ? <TableHead className="text-right">Virements (fichiers)</TableHead> : null}
              {showBank ? <TableHead className="text-right">Virements banque</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key} className={cn(!row.count && !row.dueCount && !row.bankCount && !row.transferCount && "text-muted-foreground")}>
                <TableCell>
                  {row.approx ? "≈ " : ""}
                  {row.label}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.amount ? formatDA(row.amount) : "—"}
                  {row.count ? <span className="block text-xs text-muted-foreground">{row.count} paiement(s)</span> : null}
                </TableCell>
                <TableCell>
                  {row.last ? (
                    <>
                      <span className="tabular-nums">{formatDA(row.last.montant)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {row.last.numero || "sans n°"} · {formatDate(row.last.date) || "mois déduit"}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className={cn("text-right tabular-nums", row.due > 0 && "font-medium text-destructive")}>
                  {row.due > 0 ? formatDA(row.due) : "—"}
                  {row.dueCount ? <span className="block text-xs font-normal text-muted-foreground">{row.dueCount} facture(s)</span> : null}
                </TableCell>
                {showTransfers ? (
                  <TableCell className="text-right tabular-nums">
                    {row.transfer ? formatDA(row.transfer) : "—"}
                    {row.transferCount ? <span className="block text-xs text-muted-foreground">{row.transferCount} virement(s)</span> : null}
                  </TableCell>
                ) : null}
                {showBank ? (
                  <TableCell className="text-right tabular-nums">
                    {row.bank ? formatDA(row.bank) : "—"}
                    {row.bankCount ? <span className="block text-xs text-muted-foreground">{row.bankCount} virement(s)</span> : null}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols} className="py-6 text-center text-sm text-muted-foreground">
                  Aucun paiement ni facture en attente sur cette période.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
          <TableFooter>
            <TableRow className="font-semibold">
              <TableCell>{year ? `Total ${year}` : "Total global"}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatDA(summary.total.amount)}
                <span className="block text-xs font-normal text-muted-foreground">{summary.total.invoices} facture(s) payée(s)</span>
              </TableCell>
              <TableCell />
              <TableCell className="text-right tabular-nums">
                {formatDA(summary.total.due)}
                <span className="block text-xs font-normal text-muted-foreground">{summary.total.dueCount} facture(s)</span>
              </TableCell>
              {showTransfers ? (
                <TableCell className="text-right tabular-nums">
                  {formatDA(summary.total.transfer)}
                  <span className="block text-xs font-normal text-muted-foreground">{summary.total.transferCount} virement(s)</span>
                </TableCell>
              ) : null}
              {showBank ? (
                <TableCell className="text-right tabular-nums">
                  {formatDA(summary.total.bank)}
                  <span className="block text-xs font-normal text-muted-foreground">{summary.total.bankCount} virement(s)</span>
                </TableCell>
              ) : null}
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      {rows.some((row) => row.approx > 0) ? <p className="text-xs text-muted-foreground">≈ : mois déduit du lot de virement (date exacte non saisie sur la facture). Les « en attente » sont rangés par mois de facture.</p> : null}
      {showTransfers ? <p className="text-xs text-muted-foreground">« Virements (fichiers) » : paiements présents dans les fichiers de virements importés ({TRACK_LABELS[activity].toLowerCase()}), classés par mois du lot. Rattachés au prestataire par son nom (et sa ville quand elle est indiquée) ; ils peuvent dépasser le « Payé » si la facture n&apos;est pas saisie.</p> : null}
      {showBank ? <p className="text-xs text-muted-foreground">« Virements banque » : virements retrouvés sur le relevé à partir du nom du prestataire, toutes activités confondues{data.bankFrom ? ` (relevé du ${formatDate(data.bankFrom)} au ${formatDate(data.bankTo)})` : ""}. Ils peuvent dépasser le « Payé » si une facture n&apos;est pas encore enregistrée.</p> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="text-sm font-semibold">Factures en attente ({pending.length})</h3>
          <ul className="mt-2 max-h-80 divide-y overflow-y-auto text-sm">
            {pending.length ? (
              pending.map((invoice) => (
                <li key={invoice.id} className="flex items-start justify-between gap-2 py-1.5">
                  <span>
                    <Link href={`/factures/${invoice.id}`} className="block font-medium hover:underline">
                      {invoice.numero || "sans n°"}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(invoice.date) || "date inconnue"}
                      {invoice.libelle ? ` · ${invoice.libelle}` : ""}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{formatDA(invoice.reste)}</span>
                </li>
              ))
            ) : (
              <li className="py-2 text-muted-foreground">
                <Badge variant="success">Aucune facture en attente</Badge>
              </li>
            )}
          </ul>
        </Card>
        <Card className="p-4">
          <h3 className="text-sm font-semibold">Historique des paiements ({events.length})</h3>
          <ul className="mt-2 max-h-80 divide-y overflow-y-auto text-sm">
            {events.length ? (
              events.map((event, index) => (
                <li key={`${event.invoiceId}-${index}`} className="flex items-start justify-between gap-2 py-1.5">
                  <span>
                    <Link href={`/factures/${event.invoiceId}`} className="block hover:underline">
                      {event.numero || "sans n°"}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(event.date) || (monthOfPayment(event) ? `≈ ${monthOfPayment(event).slice(5)}/${monthOfPayment(event).slice(0, 4)}` : "date inconnue")}
                      {event.mode ? ` · ${event.mode}` : ""}
                      {event.ref ? ` · ${event.ref}` : ""}
                    </span>
                  </span>
                  <span className="tabular-nums">{formatDA(event.montant)}</span>
                </li>
              ))
            ) : (
              <li className="py-2 text-muted-foreground">Aucun paiement sur cette période.</li>
            )}
          </ul>
        </Card>
      </div>
    </section>
  );
}
