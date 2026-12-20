"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { coverageRows, itemInYear, OPERATORS, OPTIONAL_OPERATORS, summarize, untypedAt, waitingDays, type MonthState, type TelecomItem } from "@/features/telecom/lib/telecom";
import { MONTHS_FR } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";

const monthName = (key: string): string => `${MONTHS_FR[Number(key.slice(5, 7)) - 1] ?? ""} ${key.slice(0, 4)}`;
const rangeLabel = (months: string[]): string => (months.length === 0 ? "mois non précisés" : months.length === 1 ? monthName(months[0] ?? "") : `${monthName(months[0] ?? "")} → ${monthName(months.at(-1) ?? "")} (${months.length} mois)`);
const CELL: Record<Exclude<MonthState, null>, { cls: string; text: string }> = {
  payee: { cls: "bg-success/20 text-success", text: "Payé" },
  a_payer: { cls: "bg-warning/20 text-warning", text: "À payer" },
  manque: { cls: "bg-destructive/20 text-destructive", text: "Manque" },
};
/** Une facture non payée depuis plus de ce nombre de jours est signalée. */
const LATE_DAYS = 15;

/** Récapitulatif des paiements d'opérateurs : cartes, mois couverts, alertes et détail (lecture seule, la saisie se fait dans les factures et les demandes). */
export function TelecomScreen({ items, today }: Readonly<{ items: TelecomItem[]; today: string }>): React.JSX.Element {
  const year = Number(today.slice(0, 4));
  const [showYear, setShowYear] = useState(String(year));
  const [operator, setOperator] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const years = useMemo(() => [...new Set([year, ...items.flatMap((item) => (item.months.length ? item.months : [item.dateFacture || item.payeLe]).map((value) => Number(value.slice(0, 4))))].filter(Boolean))].sort((a, b) => b - a), [items, year]);
  const operators = useMemo(() => OPERATORS.filter((name) => !OPTIONAL_OPERATORS.includes(name) || items.some((item) => item.operateur === name)), [items]);
  const summary = useMemo(() => summarize(items, Number(showYear), today).filter((entry) => operators.includes(entry.operateur)), [items, showYear, today, operators]);
  const late = items.filter((item) => waitingDays(item, today) > LATE_DAYS).sort((a, b) => a.dateFacture.localeCompare(b.dateFacture));
  const rows = items
    .filter((item) => itemInYear(item, Number(showYear)) && (!operator || item.operateur === operator) && (!onlyOpen || !item.paye))
    .sort((a, b) => (b.months.at(-1) ?? b.dateFacture).localeCompare(a.months.at(-1) ?? a.dateFacture) || a.operateur.localeCompare(b.operateur));
  const grid = useMemo(() => coverageRows(items, Number(showYear), today).filter((row) => !operator || row.operateur === operator), [items, showYear, today, operator]);
  const untyped = untypedAt(items).filter((item) => itemInYear(item, Number(showYear)));
  const missingTotal = grid.reduce((total, row) => total + row.missing.length, 0);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Ce récapitulatif se remplit tout seul : les paiements viennent des <strong>factures fournisseurs</strong> (état et date de règlement) et les mois payés des <strong>demandes de paiement</strong> (obligatoires pour un opérateur). Pour ajouter ou corriger, ouvre la facture ou la demande.
      </p>

      {late.length > 0 || missingTotal > 0 ? (
        <Card className="border-destructive/40 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <AlertTriangle className="size-4" />
            À surveiller (risque de blocage des lignes)
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {grid
              .filter((row) => row.missing.length > 0)
              .map((row) => (
                <li key={row.label}>
                  <strong>{row.label}</strong> : aucun paiement ni facture pour {row.missing.map((key) => monthName(key).split(" ")[0]).join(", ")} {showYear}.
                </li>
              ))}
            {late.map((item) => (
              <li key={item.id}>
                <strong>{item.operateur}{item.ligne ? ` – ${item.ligne}` : ""}</strong> – {item.ref || "sans n°"} – {formatDA(item.montant)} : en attente depuis {waitingDays(item, today)} jours (facture du {formatDate(item.dateFacture)}).
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          Année
          <NativeSelect value={showYear} onChange={(event) => setShowYear(event.target.value)} className="w-28">
            {years.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Opérateur
          <NativeSelect value={operator} onChange={(event) => setOperator(event.target.value)} className="w-48">
            <option value="">Tous</option>
            {operators.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />
          Seulement ce qui reste à payer
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {summary.map((item) => (
          <Card key={item.operateur} className="p-4">
            <p className="text-sm font-semibold">{item.operateur}</p>
            <p className="mt-2 text-xs text-muted-foreground">Payé en {showYear}</p>
            <p className="text-lg font-semibold">{formatDA(item.paid)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Reste à payer ({item.pendingCount})</p>
            <p className="text-base font-semibold">{formatDA(item.pending)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {item.lastPayment ? `Dernier paiement : ${formatDate(item.lastPayment)}` : "Aucun paiement"}
              {item.missingCount > 0 ? <span className="ml-2 font-semibold text-destructive">{item.missingCount} mois sans rien</span> : null}
            </p>
          </Card>
        ))}
      </div>

      <Card className="overflow-x-auto p-4">
        <p className="mb-2 text-sm font-semibold">Mois couverts en {showYear}</p>
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="p-1 text-left">Opérateur / ligne</th>
              {MONTHS_FR.map((name) => (
                <th key={name} className="p-1 font-medium">
                  {name.slice(0, 3)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row) => (
              <tr key={row.label}>
                <td className="whitespace-nowrap p-1 font-medium">{row.label}</td>
                {row.states.map((state, index) => (
                  <td key={index} className={`p-1 text-center font-semibold ${state ? CELL[state].cls : "text-muted-foreground"}`}>
                    {state ? CELL[state].text : "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {untyped.length > 0 && (!operator || operator === "Algérie Télécom") ? (
          <p className="mt-2 text-xs font-medium text-warning">
            {untyped.length} paiement(s) Algérie Télécom sans type de ligne ({formatDA(untyped.reduce((total, item) => total + item.montant, 0))}) : ils ne sont comptés ni en voix IP ni en ligne fixe tant que le type n&apos;est pas précisé. Ils restent visibles dans le détail ci-dessous.
          </p>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground">Un paiement de plusieurs mois (bimestre, trimestre…) colore tous les mois qu&apos;il couvre. « Manque » : mois écoulé sans facture ni paiement.</p>
      </Card>

      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Opérateur / ligne</TableHead>
              <TableHead>Origine</TableHead>
              <TableHead>Mois couverts</TableHead>
              <TableHead className="text-right">Montant</TableHead>
              <TableHead>Date facture</TableHead>
              <TableHead>Payée le</TableHead>
              <TableHead>État</TableHead>
              <TableHead>Libellé</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-muted-foreground">
                  Aucune ligne pour ce choix.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((item) => (
                <TableRow key={`${item.source}-${item.id}`}>
                  <TableCell className="font-medium">{item.operateur}{item.operateur === "Algérie Télécom" ? ` – ${item.ligne || "type non précisé"}` : item.ligne ? ` – ${item.ligne}` : ""}</TableCell>
                  <TableCell>
                    <Link href={item.href} className="text-primary hover:underline">
                      {item.source === "Demande de paiement" ? "Demande" : "Facture"} {item.ref || "sans n°"}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {rangeLabel(item.months)}
                    {item.monthsFrom === "date" ? <span className="ml-1 text-xs text-muted-foreground">(déduit de la date)</span> : null}
                  </TableCell>
                  <TableCell className="text-right font-medium">{formatDA(item.montant)}</TableCell>
                  <TableCell>{item.dateFacture ? formatDate(item.dateFacture) : "–"}</TableCell>
                  <TableCell>{item.payeLe ? formatDate(item.payeLe) : "–"}</TableCell>
                  <TableCell>{item.paye ? <Badge variant="success">Payée</Badge> : waitingDays(item, today) > LATE_DAYS ? <Badge variant="destructive">En attente</Badge> : <Badge variant="warning">En attente</Badge>}</TableCell>
                  <TableCell className="max-w-64 whitespace-normal text-xs">{item.libelle || "–"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
