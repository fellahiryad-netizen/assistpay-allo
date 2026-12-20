"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteTelecomAction, saveTelecomAction } from "@/app/actions/telecom-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { alertOf, coverage, coversYear, monthsOf, OPERATORS, statusOf, summarize, type TelecomEntry, type TelecomSuggestion } from "@/features/telecom/lib/telecom";
import { MONTHS_FR } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";

interface Form {
  id: string;
  operateur: string;
  ligne: string;
  periode: string;
  periodeFin: string;
  montant: string;
  echeance: string;
  recueLe: string;
  payeLe: string;
  commentaire: string;
}

const monthName = (periode: string): string => `${MONTHS_FR[Number(periode.slice(5, 7)) - 1] ?? ""} ${periode.slice(0, 4)}`;
const periodLabel = (periode: string, fin = ""): string => (fin ? `${monthName(periode)} → ${monthName(fin)}` : monthName(periode));
const CELL = { payee: "bg-success/20 text-success", a_payer: "bg-warning/20 text-warning", a_recuperer: "bg-muted text-muted-foreground", retard: "bg-destructive/20 text-destructive" } as const;
const CELL_TEXT = { payee: "Payé", a_payer: "À payer", a_recuperer: "À récup.", retard: "Retard" } as const;
const field = "h-10 rounded-md border border-input bg-card px-3 text-sm";

/** Suivi télécom : synthèse par opérateur, alertes de retard, tableau des factures et formulaire de saisie. */
export function TelecomScreen({ entries, today, canDelete, suggestions }: Readonly<{ entries: TelecomEntry[]; today: string; canDelete: boolean; suggestions: TelecomSuggestion[] }>): React.JSX.Element {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const year = Number(today.slice(0, 4));
  const empty: Form = { id: "", operateur: "", ligne: "", periode: today.slice(0, 7), periodeFin: "", montant: "", echeance: "", recueLe: "", payeLe: "", commentaire: "" };
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [operator, setOperator] = useState("");
  const [showYear, setShowYear] = useState(String(year));
  const [onlyOpen, setOnlyOpen] = useState(false);

  const years = useMemo(() => [...new Set([year, ...entries.map((entry) => Number(entry.periode.slice(0, 4)))])].sort((a, b) => b - a), [entries, year]);
  const summary = useMemo(() => summarize(entries, Number(showYear), today), [entries, showYear, today]);
  const grid = useMemo(() => coverage(entries.filter((entry) => !operator || entry.operateur === operator), Number(showYear), today), [entries, operator, showYear, today]);
  const alerts = entries.filter((entry) => alertOf(entry, today) !== null).sort((a, b) => a.echeance.localeCompare(b.echeance));
  const toRecover = entries.filter((entry) => statusOf(entry) === "a_recuperer");
  const rows = entries
    .filter((entry) => coversYear(entry, Number(showYear)) && (!operator || entry.operateur === operator) && (!onlyOpen || !entry.payeLe))
    .sort((a, b) => b.periode.localeCompare(a.periode) || a.operateur.localeCompare(b.operateur) || a.ligne.localeCompare(b.ligne));

  function edit(entry: TelecomEntry): void {
    setError(null);
    setForm({ id: entry.id, operateur: entry.operateur, ligne: entry.ligne, periode: entry.periode, periodeFin: entry.periodeFin, montant: String(entry.montant), echeance: entry.echeance, recueLe: entry.recueLe, payeLe: entry.payeLe, commentaire: entry.commentaire });
  }

  function fromSuggestion(item: TelecomSuggestion): void {
    setError(null);
    setForm({ ...empty, operateur: item.operateur, ligne: item.ligne, periode: item.periode || item.date.slice(0, 7), periodeFin: item.periodeFin, montant: String(item.montant), payeLe: item.date, recueLe: item.date, commentaire: `${item.source} : ${item.libelle}` });
  }

  function submit(): void {
    if (!form) return;
    startTransition(async () => {
      setError(null);
      const montant = Number(form.montant.replace(/\s/g, "").replace(",", "."));
      const result = await saveTelecomAction({ ...(form.id ? { id: form.id } : {}), operateur: form.operateur as never, ligne: form.ligne, periode: form.periode, periodeFin: form.periodeFin, montant: Number.isFinite(montant) && form.montant.trim() !== "" ? montant : (undefined as never), echeance: form.echeance, recueLe: form.recueLe, payeLe: form.payeLe, commentaire: form.commentaire });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setForm(null);
      router.refresh();
    });
  }

  function remove(entry: TelecomEntry): void {
    if (!window.confirm(`Supprimer définitivement ${entry.operateur} – ${periodLabel(entry.periode, entry.periodeFin)} (${formatDA(entry.montant)}) ?`)) return;
    startTransition(async () => {
      const result = await deleteTelecomAction({ id: entry.id });
      if (!result.success) setError(result.error);
      else router.refresh();
    });
  }

  const set = (key: keyof Form) => (event: { target: { value: string } }) => setForm((current) => (current ? { ...current, [key]: event.target.value } : current));

  return (
    <div className="flex flex-col gap-4">
      {alerts.length > 0 || toRecover.length > 0 ? (
        <Card className="border-destructive/40 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <AlertTriangle className="size-4" />
            À traiter en priorité
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {alerts.map((entry) => (
              <li key={entry.id}>
                <strong>{entry.operateur}</strong> {entry.ligne ? `(${entry.ligne}) ` : ""}– {periodLabel(entry.periode, entry.periodeFin)} – {formatDA(entry.montant)} :{" "}
                {alertOf(entry, today) === "retard" ? `échéance dépassée (${formatDate(entry.echeance)})` : `à payer avant le ${formatDate(entry.echeance)}`}
              </li>
            ))}
            {toRecover.length > 0 ? <li className="text-muted-foreground">{toRecover.length} facture(s) pas encore récupérée(s).</li> : null}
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
            {OPERATORS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />
          Seulement ce qui reste à payer
        </label>
        <Button type="button" className="ml-auto" onClick={() => { setError(null); setForm(empty); }}>
          <Plus />
          Ajouter une facture / un paiement
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {summary.map((item) => (
          <Card key={item.operateur} className="p-4">
            <p className="text-sm font-semibold">{item.operateur}</p>
            <p className="mt-2 text-xs text-muted-foreground">Payé en {showYear}</p>
            <p className="text-lg font-semibold">{formatDA(item.paid)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Reste à payer</p>
            <p className="text-base font-semibold">{formatDA(item.pending)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {item.lastPayment ? `Dernier paiement : ${formatDate(item.lastPayment)}` : "Aucun paiement"}
              {item.late > 0 ? <span className="ml-2 font-semibold text-destructive">{item.late} en retard</span> : null}
            </p>
          </Card>
        ))}
      </div>

      {form ? (
        <Card className="flex flex-col gap-3 p-4">
          <p className="text-sm font-semibold">{form.id ? "Modifier la ligne" : "Nouvelle facture / nouveau paiement"}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs font-medium">
              Opérateur
              <NativeSelect value={form.operateur} onChange={set("operateur")}>
                <option value="">Choisir…</option>
                {OPERATORS.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Ligne, contrat ou agence
              <input className={field} value={form.ligne} maxLength={120} onChange={set("ligne")} placeholder="Ex. ligne 023… / siège" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Premier mois couvert
              <input className={field} type="month" value={form.periode} onChange={set("periode")} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Dernier mois (si plusieurs mois payés ensemble)
              <input className={field} type="month" value={form.periodeFin} min={form.periode} onChange={set("periodeFin")} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Montant (DA)
              <input className={field} inputMode="decimal" value={form.montant} onChange={set("montant")} placeholder="0,00" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Date limite de paiement
              <input className={field} type="date" value={form.echeance} onChange={set("echeance")} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Facture récupérée le
              <input className={field} type="date" value={form.recueLe} onChange={set("recueLe")} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Payée le
              <input className={field} type="date" value={form.payeLe} onChange={set("payeLe")} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Commentaire (mensualité payée…)
              <input className={field} value={form.commentaire} maxLength={300} onChange={set("commentaire")} />
            </label>
          </div>
          {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={submit}>
              Enregistrer
            </Button>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>
              Annuler
            </Button>
          </div>
        </Card>
      ) : error ? (
        <p className="text-xs font-medium text-destructive">{error}</p>
      ) : null}

      {grid.length > 0 ? (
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
                <tr key={`${row.operateur}-${row.ligne}`}>
                  <td className="whitespace-nowrap p-1 font-medium">
                    {row.operateur}
                    {row.ligne ? ` – ${row.ligne}` : ""}
                  </td>
                  {row.months.map((state, index) => (
                    <td key={index} className={`p-1 text-center font-semibold ${state ? CELL[state] : "text-muted-foreground"}`}>
                      {state ? CELL_TEXT[state] : "–"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">Un paiement de plusieurs mois (bimestre, trimestre…) colore tous les mois qu&apos;il couvre. Un « – » veut dire que rien n&apos;est saisi pour ce mois.</p>
        </Card>
      ) : null}

      {suggestions.length > 0 ? (
        <Card className="p-4">
          <p className="text-sm font-semibold">Paiements déjà passés (demandes de paiement et relevé), pas encore dans le suivi</p>
          <p className="mb-2 text-xs text-muted-foreground">Clique sur « Reprendre » : le formulaire se remplit, tu vérifies le mois et la ligne, puis tu enregistres.</p>
          <ul className="flex flex-col gap-1 text-sm">
            {suggestions.map((item) => (
              <li key={`${item.source}-${item.operateur}-${item.date}-${item.montant}-${item.libelle}`} className="flex flex-wrap items-center gap-2">
                <Badge variant="muted">{item.source}</Badge>
                <span className="font-medium">{item.operateur}</span>
                <span>{formatDate(item.date)}</span>
                <span className="font-semibold">{formatDA(item.montant)}</span>
                {item.periode ? <Badge variant="success">{periodLabel(item.periode, item.periodeFin)}</Badge> : <Badge variant="warning">mois non précisés</Badge>}
                <span className="max-w-96 truncate text-xs text-muted-foreground">{item.libelle}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => fromSuggestion(item)}>
                  Reprendre
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Opérateur</TableHead>
              <TableHead>Ligne / contrat</TableHead>
              <TableHead>Mois couverts</TableHead>
              <TableHead className="text-right">Montant</TableHead>
              <TableHead>Échéance</TableHead>
              <TableHead>Récupérée</TableHead>
              <TableHead>Payée le</TableHead>
              <TableHead>État</TableHead>
              <TableHead>Commentaire</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-muted-foreground">
                  Aucune ligne pour ce choix.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((entry) => {
                const status = statusOf(entry);
                const alert = alertOf(entry, today);
                return (
                  <TableRow key={entry.id}>
                    <TableCell className="font-medium">{entry.operateur}</TableCell>
                    <TableCell>{entry.ligne || "–"}</TableCell>
                    <TableCell>{periodLabel(entry.periode, entry.periodeFin)}{entry.periodeFin ? <span className="ml-1 text-xs text-muted-foreground">({monthsOf(entry).length} mois)</span> : null}</TableCell>
                    <TableCell className="text-right font-medium">{formatDA(entry.montant)}</TableCell>
                    <TableCell className={alert === "retard" ? "font-semibold text-destructive" : ""}>{entry.echeance ? formatDate(entry.echeance) : "–"}</TableCell>
                    <TableCell>{entry.recueLe ? formatDate(entry.recueLe) : "–"}</TableCell>
                    <TableCell>{entry.payeLe ? formatDate(entry.payeLe) : "–"}</TableCell>
                    <TableCell>
                      {status === "payee" ? <Badge variant="success">Payée</Badge> : alert === "retard" ? <Badge variant="destructive">En retard</Badge> : status === "a_payer" ? <Badge variant="warning">À payer</Badge> : <Badge variant="muted">À récupérer</Badge>}
                    </TableCell>
                    <TableCell className="max-w-64 whitespace-normal text-xs">{entry.commentaire || "–"}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button type="button" size="sm" variant="ghost" aria-label="Modifier" onClick={() => edit(entry)}>
                          <Pencil />
                        </Button>
                        {canDelete ? (
                          <Button type="button" size="sm" variant="ghost" aria-label="Supprimer" disabled={busy} onClick={() => remove(entry)}>
                            <Trash2 />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
