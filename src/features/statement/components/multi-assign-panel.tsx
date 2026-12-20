"use client";

import { useState, useTransition, type FormEvent } from "react";
import { assignLinesAction, searchInvoicesForLinesAction } from "@/app/actions/statement-actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { PARTNERS, guessPartner, partnerConfig, type PartnerKey } from "@/features/statement/lib/partner-choice";
import type { InvoiceForLines } from "@/features/statement/services/statement-service";
import type { StatementLineDTO } from "@/features/statement/types";
import { formatDA, formatDate } from "@/utils/format";

/** Rapprochement de plusieurs virements reçus avec une même facture : on coche les virements, on choisit la facture. */
export function MultiAssignPanel({ lines }: Readonly<{ lines: StatementLineDTO[] }>): React.JSX.Element | null {
  const credits = lines.filter((line) => line.sens === "CREDIT" && line.status === "A_TRAITER");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [partenaire, setPartenaire] = useState<PartnerKey | null>(null);
  const [succursale, setSuccursale] = useState("");
  const [invoices, setInvoices] = useState<InvoiceForLines[] | null>(null);
  const [invoiceId, setInvoiceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  if (credits.length < 2) return null;
  const total = credits.filter((line) => picked.has(line.id)).reduce((sum, line) => sum + line.montant, 0);
  const chosen = invoices?.find((invoice) => invoice.invoiceId === invoiceId);

  /** Cherche les factures : compagnie et succursale choisies, la facture au même total en premier. */
  function load(next: { partenaire: PartnerKey | null; succursale: string; q: string; total: number }): void {
    setError(null);
    startTransition(async () => {
      const config = next.partenaire ? partnerConfig(next.partenaire) : null;
      const result = await searchInvoicesForLinesAction({
        q: next.q,
        ...(next.partenaire ? { partenaire: next.partenaire } : {}),
        ...(config && config.branches.length > 0 && next.succursale ? { succursale: next.succursale } : {}),
        total: next.total,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setInvoices(result.data);
      const exact = result.data.find((invoice) => invoice.exact);
      setInvoiceId((current) => (result.data.some((invoice) => invoice.invoiceId === current) ? current : exact?.invoiceId ?? ""));
    });
  }

  function search(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    load({ partenaire, succursale, q: query, total });
  }

  /** Change la compagnie ou la succursale : la liste est rechargée. */
  function choose(next: PartnerKey | null, branch: string): void {
    setPartenaire(next);
    setSuccursale(branch);
    const config = next ? partnerConfig(next) : null;
    if (!next || (config && config.branches.length > 0 && !branch)) {
      setInvoices(null);
      setInvoiceId("");
      return;
    }
    load({ partenaire: next, succursale: branch, q: query, total });
  }

  function toggle(id: string): void {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
    const sum = credits.filter((line) => next.has(line.id)).reduce((acc, line) => acc + line.montant, 0);
    // Première sélection : on propose la compagnie reconnue dans le libellé du virement.
    let current = partenaire;
    if (!current && next.size > 0) {
      const first = credits.find((line) => next.has(line.id));
      current = first ? guessPartner(first.libelle) : null;
      if (current) setPartenaire(current);
    }
    const config = current ? partnerConfig(current) : null;
    if (current && config && (config.branches.length === 0 || succursale)) load({ partenaire: current, succursale, q: query, total: sum });
  }

  function confirm(): void {
    setError(null);
    startTransition(async () => {
      const result = await assignLinesAction({ lineIds: [...picked], invoiceId });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setDone(`${result.data.lines} virement(s) rapproché(s). ${result.data.remaining > 0.5 ? `Reste à régler sur la facture : ${formatDA(result.data.remaining)}.` : "La facture est soldée."}`);
      setPicked(new Set());
      setInvoiceId("");
      setInvoices(null);
    });
  }

  if (!open) {
    return (
      <div className="mb-3">
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Rapprocher plusieurs virements d&apos;une même facture
        </Button>
        {done ? <p className="mt-2 text-sm font-medium">{done}</p> : null}
      </div>
    );
  }
  return (
    <Card className="mb-4 flex flex-col gap-3 p-4">
      <p className="text-sm font-bold">1. Coche les virements reçus qui règlent la même facture</p>
      <ul className="max-h-64 divide-y overflow-auto rounded-md border">
        {credits.map((line) => (
          <li key={line.id}>
            <label className="flex cursor-pointer items-center gap-3 p-2 text-sm">
              <input type="checkbox" checked={picked.has(line.id)} onChange={() => toggle(line.id)} />
              <span className="w-24 shrink-0 tabular-nums">{formatDate(line.date)}</span>
              <span className="w-32 shrink-0 text-right font-medium tabular-nums">{formatDA(line.montant)}</span>
              <span className="min-w-0 flex-1 truncate">{line.numero ? `n° ${line.numero} · ` : ""}{line.libelle}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-sm font-bold">
        {picked.size} virement(s) choisi(s) — total {formatDA(total)}
      </p>
      <p className="text-sm font-bold">2. Choisis la compagnie{partenaire && partnerConfig(partenaire).branches.length > 0 ? " et la succursale" : ""}</p>
      <div className="flex flex-wrap gap-2">
        {PARTNERS.map((partner) => (
          <Button key={partner.key} type="button" size="sm" variant={partenaire === partner.key ? "default" : "outline"} aria-pressed={partenaire === partner.key} onClick={() => choose(partner.key, partner.key === partenaire ? succursale : "")}>
            {partner.label}
          </Button>
        ))}
      </div>
      {partenaire && partnerConfig(partenaire).branches.length > 0 ? (
        <NativeSelect value={succursale} onChange={(event) => choose(partenaire, event.target.value)} aria-label={`Succursale ${partenaire}`}>
          <option value="">Choisir la succursale…</option>
          {partnerConfig(partenaire).branches.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      <p className="text-sm font-bold">3. La facture : celle au même total est proposée en premier, sinon choisis le mois (tape par exemple « septembre »)</p>
      <form onSubmit={search} className="flex gap-2">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Mois, n° de facture ou montant" className="h-9 flex-1 rounded-md border bg-background px-2 text-sm" />
        <Button type="submit" variant="outline" disabled={busy}>
          Chercher
        </Button>
      </form>
      {invoices ? (
        invoices.length === 0 ? (
          <p className="text-sm">Aucune facture en attente ne correspond.</p>
        ) : (
          <ul className="max-h-64 divide-y overflow-auto rounded-md border">
            {invoices.map((invoice) => (
              <li key={invoice.invoiceId}>
                <label className="flex cursor-pointer items-center gap-3 p-2 text-sm">
                  <input type="radio" name="facture" checked={invoiceId === invoice.invoiceId} onChange={() => setInvoiceId(invoice.invoiceId)} />
                  <span className="min-w-0 flex-1 truncate">{invoice.label}</span>
                  <span className="shrink-0 font-medium tabular-nums">{invoice.exact ? "= total · " : ""}reste {formatDA(invoice.remaining)}</span>
                </label>
              </li>
            ))}
          </ul>
        )
      ) : !partenaire ? (
        <p className="text-xs text-muted-foreground">Choisis la compagnie pour voir ses factures.</p>
      ) : null}
      {chosen && picked.size > 0 ? (
        <p className="text-sm font-bold">
          {formatDA(total)} sur {formatDA(chosen.remaining)} restant : {total > chosen.remaining + 0.5 ? "le total dépasse le reste à régler." : total >= chosen.remaining - 0.5 ? "la facture sera soldée." : `il restera ${formatDA(chosen.remaining - total)}.`}
        </p>
      ) : null}
      {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="button" disabled={busy || picked.size === 0 || !invoiceId} onClick={confirm}>
          Rapprocher à la facture
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Fermer
        </Button>
      </div>
    </Card>
  );
}
