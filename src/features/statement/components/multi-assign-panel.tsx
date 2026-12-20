"use client";

import { useState, useTransition, type FormEvent } from "react";
import { assignLinesAction, searchInvoicesForLinesAction } from "@/app/actions/statement-actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { InvoiceForLines } from "@/features/statement/services/statement-service";
import type { StatementLineDTO } from "@/features/statement/types";
import { formatDA, formatDate } from "@/utils/format";

/** Rapprochement de plusieurs virements reçus avec une même facture : on coche les virements, on choisit la facture. */
export function MultiAssignPanel({ lines }: Readonly<{ lines: StatementLineDTO[] }>): React.JSX.Element | null {
  const credits = lines.filter((line) => line.sens === "CREDIT" && line.status === "A_TRAITER");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [invoices, setInvoices] = useState<InvoiceForLines[] | null>(null);
  const [invoiceId, setInvoiceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  if (credits.length < 2) return null;
  const total = credits.filter((line) => picked.has(line.id)).reduce((sum, line) => sum + line.montant, 0);
  const chosen = invoices?.find((invoice) => invoice.invoiceId === invoiceId);

  function toggle(id: string): void {
    setPicked((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function search(event?: FormEvent<HTMLFormElement>): void {
    event?.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await searchInvoicesForLinesAction({ q: query });
      if (!result.success) setError(result.error);
      else setInvoices(result.data);
    });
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
      <p className="text-sm font-bold">2. Cherche la facture (nom, n° de facture, succursale ou montant)</p>
      <form onSubmit={search} className="flex gap-2">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex. CAAR Annaba septembre" className="h-9 flex-1 rounded-md border bg-background px-2 text-sm" />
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
                  <span className="shrink-0 font-medium tabular-nums">reste {formatDA(invoice.remaining)}</span>
                </label>
              </li>
            ))}
          </ul>
        )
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
