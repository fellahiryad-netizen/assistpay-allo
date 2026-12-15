"use client";

import { useMemo, useState, useTransition } from "react";
import { Banknote, CheckCircle2, ChevronDown, ChevronRight, Plus, Undo2 } from "lucide-react";
import { cancelChequeRemiseAction, createChequeRemiseAction } from "@/app/actions/cheque-actions";
import { Notice } from "@/components/common/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { remiseBalanced, remiseGap } from "@/features/cheques/lib/cheques-remise";
import type { RemiseCandidate, RemiseView } from "@/features/cheques/services/cheque-remise-service";
import { formatDA, formatDate } from "@/utils/format";

const STATE_LABEL: Readonly<Record<RemiseView["state"], { label: string; variant: "warning" | "success" | "muted" }>> = {
  en_remise: { label: "En remise, en attente du relevé", variant: "warning" },
  rapproche: { label: "Rapproché au relevé", variant: "success" },
  annule: { label: "Retiré", variant: "muted" },
};

function parseAmount(value: string): number {
  const number = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

interface DialogProps {
  candidates: RemiseCandidate[];
  today: string;
}

function NewChequeDialog({ candidates, today }: Readonly<DialogProps>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [numero, setNumero] = useState("");
  const [banque, setBanque] = useState("BADR");
  const [montant, setMontant] = useState("");
  const [date, setDate] = useState(today);
  const [client, setClient] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  const clients = useMemo(() => [...new Set(candidates.map((item) => item.tiers))].sort((a, b) => a.localeCompare(b, "fr")), [candidates]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return candidates.filter((item) => (!client || item.tiers === client) && (!needle || `${item.tiers} ${item.numero} ${item.libelle}`.toLowerCase().includes(needle)));
  }, [candidates, client, search]);
  const global = parseAmount(montant);
  const chosen = candidates.filter((item) => picked.has(item.id));
  const amounts = chosen.map((item) => item.montant);
  const total = Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100;
  const gap = remiseGap(global, amounts);
  const balanced = remiseBalanced(global, amounts);

  function toggle(id: string): void {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function reset(): void {
    setNumero("");
    setMontant("");
    setPicked(new Set());
    setSearch("");
    setError(null);
  }

  function submit(): void {
    setError(null);
    startTransition(async () => {
      const result = await createChequeRemiseAction({ numero, banque, montant: global, dateRemise: date, invoiceIds: [...picked] });
      if (result.success) {
        setOpen(false);
        reset();
      } else setError(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus />
          Chèque en remise
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mettre un chèque en remise</DialogTitle>
          <DialogDescription>Les factures cochées restent en attente. Elles sont réglées au rapprochement du relevé, à la date de la banque.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field id="cr-numero" label="N° du chèque">
            <Input id="cr-numero" value={numero} onChange={(event) => setNumero(event.target.value)} inputMode="numeric" placeholder="7992843" />
          </Field>
          <Field id="cr-banque" label="Banque">
            <Input id="cr-banque" value={banque} onChange={(event) => setBanque(event.target.value)} />
          </Field>
          <Field id="cr-montant" label="Montant global (DA)">
            <Input id="cr-montant" value={montant} onChange={(event) => setMontant(event.target.value)} inputMode="decimal" placeholder="12641131,05" />
          </Field>
          <Field id="cr-date" label="Date de remise">
            <Input id="cr-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="cr-client" label="Client">
            <NativeSelect id="cr-client" value={client} onChange={(event) => setClient(event.target.value)}>
              <option value="">Tous les clients</option>
              {clients.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="cr-search" label="Rechercher une facture">
            <Input id="cr-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="N°, libellé…" />
          </Field>
        </div>
        <div className="max-h-64 overflow-y-auto rounded-md border">
          {visible.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Aucune facture en attente pour cette recherche.</p>
          ) : (
            <ul className="divide-y">
              {visible.map((item) => (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                    <input type="checkbox" checked={picked.has(item.id)} onChange={() => toggle(item.id)} className="size-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {item.tiers} · {item.numero || "sans n°"}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {item.libelle} · {formatDate(item.dateFacture)}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{formatDA(item.montant)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={`rounded-md border p-3 text-sm ${balanced ? "border-success/50 bg-success/10" : "border-warning/50 bg-warning/10"}`} aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {chosen.length} facture(s) cochée(s) · <strong className="tabular-nums">{formatDA(total)}</strong> sur <strong className="tabular-nums">{formatDA(global)}</strong>
            </span>
            <span className="font-semibold">{balanced ? "Le compte est bon" : global <= 0 ? "Saisissez le montant global" : gap > 0 ? `Il manque ${formatDA(gap)}` : `${formatDA(Math.abs(gap))} en trop`}</span>
          </div>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Fermer
          </Button>
          <Button onClick={submit} disabled={pending || !balanced || !numero.trim()}>
            <Banknote />
            Mettre en remise
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Chèques remis à la banque et factures qu'ils couvrent, en attente du rapprochement du relevé. */
export function ChequesRemisePanel({ remises, candidates, canEdit, today }: Readonly<{ remises: RemiseView[]; candidates: RemiseCandidate[]; canEdit: boolean; today: string }>): React.JSX.Element {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const shown = remises.filter((remise) => remise.state !== "annule");
  const open = shown.filter((remise) => remise.state === "en_remise");
  const openTotal = open.reduce((sum, remise) => sum + remise.montant, 0);

  function toggle(id: string): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function cancel(id: string): void {
    setError(null);
    startTransition(async () => {
      const result = await cancelChequeRemiseAction(id);
      if (!result.success) setError(result.error);
    });
  }

  if (shown.length === 0 && !canEdit) return <></>;
  return (
    <section className="mb-4 rounded-lg border bg-card p-4" aria-label="Chèques en remise">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Chèques en remise</h2>
          <p className="text-xs text-muted-foreground">
            {open.length > 0 ? `${open.length} chèque(s) en route pour ${formatDA(openTotal)}, en attente du relevé.` : "Aucun chèque en route pour le moment."}
          </p>
        </div>
        {canEdit ? <NewChequeDialog candidates={candidates} today={today} /> : null}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {shown.length > 0 ? (
        <div className="mt-3 overflow-x-auto rounded-md border">
          <table className="w-full min-w-max text-sm">
            <thead className="bg-muted/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2" aria-label="Détail" />
                <th className="px-2 py-2 text-left">Chèque n°</th>
                <th className="px-2 py-2 text-left">Banque</th>
                <th className="px-2 py-2 text-left">Remis le</th>
                <th className="px-2 py-2 text-left">Par</th>
                <th className="px-2 py-2 text-right">Factures</th>
                <th className="px-2 py-2 text-right">Montant global</th>
                <th className="px-2 py-2 text-left">État</th>
              </tr>
            </thead>
            {shown.map((remise) => {
              const isOpen = expanded.has(remise.id);
              return (
                <tbody key={remise.id} className="border-t">
                  <tr className="cursor-pointer hover:bg-muted/40" onClick={() => toggle(remise.id)}>
                    <td className="px-2 py-2">
                      <button type="button" className="flex items-center" aria-expanded={isOpen} aria-label={`Détail du chèque ${remise.numero}`} onClick={(event) => { event.stopPropagation(); toggle(remise.id); }}>
                        {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
                    </td>
                    <td className="px-2 py-2 font-semibold">{remise.numero}</td>
                    <td className="px-2 py-2">{remise.banque || "banque ?"}</td>
                    <td className="whitespace-nowrap px-2 py-2">{formatDate(remise.dateRemise)}</td>
                    <td className="px-2 py-2">{remise.by}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{remise.invoices.length}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums">{formatDA(remise.montant)}</td>
                    <td className="px-2 py-2">
                      <Badge variant={STATE_LABEL[remise.state].variant}>
                        {remise.state === "rapproche" ? <CheckCircle2 className="mr-1 inline size-3" /> : null}
                        {STATE_LABEL[remise.state].label}
                        {remise.reglesLe ? ` · ${formatDate(remise.reglesLe)}` : ""}
                      </Badge>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="bg-muted/30">
                      <td />
                      <td colSpan={7} className="px-2 py-2">
                        <ul className="flex flex-col gap-1 text-xs">
                          {remise.invoices.map((invoice) => (
                            <li key={invoice.id} className="flex justify-between gap-4">
                              <span>
                                {invoice.tiers} · {invoice.numero || "sans n°"} · {invoice.libelle}
                              </span>
                              <span className="whitespace-nowrap tabular-nums">{formatDA(invoice.montant)}</span>
                            </li>
                          ))}
                        </ul>
                        {canEdit && remise.state === "en_remise" ? (
                          <div className="mt-2 flex justify-end">
                            <Button size="sm" variant="outline" disabled={pending} onClick={() => cancel(remise.id)}>
                              <Undo2 />
                              Retirer (chèque rejeté ou erreur)
                            </Button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              );
            })}
          </table>
        </div>
      ) : null}
    </section>
  );
}
