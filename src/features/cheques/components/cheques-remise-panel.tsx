"use client";

import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { Banknote, CheckCircle2, Landmark, ChevronDown, ChevronRight, Plus, Undo2 } from "lucide-react";
import { cancelChequeRemiseAction, createChequeRemiseAction, createVirementRemiseAction, readVirementPdfAction } from "@/app/actions/cheque-actions";
import { Notice } from "@/components/common/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { remiseGap, remiseBalanced, virementBalanced } from "@/features/cheques/lib/cheques-remise";
import { guessClient, matchTransferLines, parseAmounts, suggestInvoiceSets } from "@/features/cheques/lib/suggest-remise";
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

type RemiseMode = "cheque" | "virement";

interface DialogProps {
  candidates: RemiseCandidate[];
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: RemiseMode;
  onModeChange: (mode: RemiseMode) => void;
}

/** Choix « Chèque » ou « Virement » en haut de la fenêtre de remise. */
function ModeSwitch({ mode, onModeChange }: Readonly<{ mode: RemiseMode; onModeChange: (mode: RemiseMode) => void }>): React.JSX.Element {
  return (
    <div className="flex gap-2" role="group" aria-label="Type de remise">
      <Button type="button" size="sm" variant={mode === "cheque" ? "default" : "outline"} aria-pressed={mode === "cheque"} onClick={() => onModeChange("cheque")}>
        <Banknote />
        Chèque
      </Button>
      <Button type="button" size="sm" variant={mode === "virement" ? "default" : "outline"} aria-pressed={mode === "virement"} onClick={() => onModeChange("virement")}>
        <Landmark />
        Virement
      </Button>
    </div>
  );
}

/** Bouton unique « Nouvelle remise » : chèque (avec son numéro) ou virement global (sans numéro de chèque). */
function NewRemiseDialog({ candidates, today }: Readonly<{ candidates: RemiseCandidate[]; today: string }>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<RemiseMode>("cheque");
  const shared = { candidates, today, open, onOpenChange: setOpen, mode, onModeChange: setMode };
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus />
        Nouvelle remise
      </Button>
      {mode === "cheque" ? <NewChequeDialog {...shared} /> : <NewVirementDialog {...shared} />}
    </>
  );
}

function NewChequeDialog({ candidates, today, open, onOpenChange, mode, onModeChange }: Readonly<DialogProps>): React.JSX.Element {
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
        onOpenChange(false);
        reset();
      } else setError(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <ModeSwitch mode={mode} onModeChange={onModeChange} />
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
          <Button variant="outline" onClick={() => onOpenChange(false)}>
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


function NewVirementDialog({ candidates, today, open, onOpenChange, mode, onModeChange }: Readonly<DialogProps>): React.JSX.Element {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [payeur, setPayeur] = useState("");
  const [reference, setReference] = useState("");
  const [montant, setMontant] = useState("");
  const [date, setDate] = useState(today);
  const [client, setClient] = useState("");
  const [search, setSearch] = useState("");
  /** Facture cochée → numéro du virement (1 par défaut) quand le global est découpé. */
  const [picked, setPicked] = useState<ReadonlyMap<string, number>>(new Map());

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
  const balanced = virementBalanced(global, amounts);
  const groups = [...new Set(chosen.map((item) => picked.get(item.id) ?? 1))].sort((a, b) => a - b);
  const [detail, setDetail] = useState("");
  const [matchNote, setMatchNote] = useState<{ tone: "success" | "warning"; text: string } | null>(null);
  /** Factures sur lesquelles porte la recherche : le client choisi, sinon celles dont le client ressemble au payeur, sinon toutes. */
  const scoped = useMemo(() => {
    if (client) return candidates.filter((item) => item.tiers === client);
    const key = payeur.trim().toLowerCase();
    const like = key.length >= 2 ? candidates.filter((item) => item.tiers.toLowerCase().includes(key)) : [];
    return like.length ? like : candidates;
  }, [candidates, client, payeur]);
  const deferredGlobal = useDeferredValue(global);
  const suggestions = useMemo(() => (picked.size === 0 ? suggestInvoiceSets(deferredGlobal, scoped) : []), [deferredGlobal, scoped, picked.size]);
  const byId = useMemo(() => new Map(candidates.map((item) => [item.id, item])), [candidates]);
  const label = (id: string): string => {
    const item = byId.get(id);
    return item ? item.numero || item.libelle.slice(0, 24) || item.tiers : id;
  };

  function applySuggestion(ids: string[]): void {
    setMatchNote(null);
    setPicked(new Map(ids.map((id) => [id, 1] as const)));
  }

  /** Rapproche chaque montant d'un détail de virements d'une facture ou d'un groupe de factures, et en fait un virement par ligne. */
  function applyMatches(lines: number[], pool: RemiseCandidate[], globalNow: number): void {
    /* D'abord parmi les factures du client deviné ; les virements restants sont cherchés parmi toutes les factures en attente (ex. factures TPA établies au nom d'Allo Assistance mais payées par GAM). */
    const matches = matchTransferLines(lines, pool);
    if (pool.length < candidates.length && matches.some((match) => !match.found)) {
      const used = new Set(matches.flatMap((match) => match.ids));
      const rest = candidates.filter((item) => !used.has(item.id));
      const names = [...new Set(rest.map((item) => item.tiers))].sort((x, y) => rest.filter((item) => item.tiers === y).length - rest.filter((item) => item.tiers === x).length);
      for (const name of names) {
        const pending = matches.flatMap((match, index) => (match.found ? [] : [index]));
        if (pending.length === 0) break;
        const retry = matchTransferLines(pending.map((index) => matches[index]?.montant ?? 0), rest.filter((item) => item.tiers === name && !matches.some((match) => match.ids.includes(item.id))));
        retry.forEach((match, position) => {
          const index = pending[position];
          if (index !== undefined && match.found) matches[index] = match;
        });
      }
    }
    const next = new Map<string, number>();
    matches.forEach((match, index) => match.ids.forEach((id) => next.set(id, index + 1)));
    setPicked(next);
    const sum = Math.round(lines.reduce((acc, value) => acc + value, 0) * 100) / 100;
    if (globalNow <= 0) setMontant(sum.toFixed(2).replace(".", ","));
    const missing = matches.filter((match) => !match.found);
    const base = `${matches.length - missing.length} virement(s) sur ${matches.length} rapproché(s) · total du détail ${formatDA(sum)}${globalNow > 0 && Math.abs(sum - globalNow) > 0.02 ? ` (différent du global saisi : ${formatDA(globalNow)})` : ""}.`;
    setMatchNote({ tone: missing.length ? "warning" : "success", text: missing.length ? `${base} Sans facture trouvée : ${missing.map((match) => formatDA(match.montant)).join(", ")}.` : base });
  }

  function matchDetail(): void {
    const lines = parseAmounts(detail);
    if (lines.length === 0) {
      setMatchNote({ tone: "warning", text: "Aucun montant lu : collez un montant par ligne (ex. 11 101 511,79)." });
      return;
    }
    applyMatches(lines, scoped, global);
  }

  /** Importe le PDF « Liste des transactions » de la banque : remplit le global, la date, la référence et le détail, puis rapproche. */
  function importPdf(file: File | undefined): void {
    if (!file) return;
    setMatchNote(null);
    const body = new FormData();
    body.set("file", file);
    startTransition(async () => {
      const result = await readVirementPdfAction(body);
      if (!result.success) {
        setMatchNote({ tone: "warning", text: result.error });
        return;
      }
      const list = result.data;
      const guessed = client || guessClient(list.montants, candidates) || "";
      setClient(guessed);
      if (!payeur.trim()) setPayeur(guessed ? guessed.split(" ")[0] ?? guessed : list.payeur);
      if (list.reference && !reference.trim()) setReference(list.reference);
      if (list.date) setDate(list.date);
      setMontant(list.total.toFixed(2).replace(".", ","));
      setDetail(list.montants.map((value) => value.toFixed(2).replace(".", ",")).join("\n"));
      applyMatches(list.montants, guessed ? candidates.filter((item) => item.tiers === guessed) : candidates, list.total);
      if (list.warnings.length) setError(list.warnings.join(" "));
    });
  }

  function toggle(id: string): void {
    setPicked((current) => {
      const next = new Map(current);
      if (next.has(id)) next.delete(id);
      else next.set(id, 1);
      return next;
    });
  }

  function setGroup(id: string, group: number): void {
    setPicked((current) => new Map(current).set(id, Math.max(1, Math.min(30, group || 1))));
  }

  function submit(): void {
    setError(null);
    const lignes = groups.map((group) => ({ invoiceIds: chosen.filter((item) => (picked.get(item.id) ?? 1) === group).map((item) => item.id) }));
    startTransition(async () => {
      const result = await createVirementRemiseAction({ payeur, reference, montant: global, dateRemise: date, lignes });
      if (result.success) {
        onOpenChange(false);
        setPicked(new Map());
        setMontant("");
        setReference("");
        setSearch("");
      } else setError(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <ModeSwitch mode={mode} onModeChange={onModeChange} />
        <DialogHeader>
          <DialogTitle>Virement global à recevoir</DialogTitle>
          <DialogDescription>
            Les factures cochées restent en attente. Quand le montant arrive sur le relevé, elles sont rapprochées et réglées automatiquement. Si le payeur fait plusieurs virements, donnez à chaque facture le numéro de son virement.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field id="vg-payeur" label="Payeur">
            <Input id="vg-payeur" value={payeur} onChange={(event) => setPayeur(event.target.value)} placeholder="GAM" />
          </Field>
          <Field id="vg-ref" label="Référence (facultatif)">
            <Input id="vg-ref" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="honoraires" />
          </Field>
          <Field id="vg-montant" label="Montant global (DA)">
            <Input id="vg-montant" value={montant} onChange={(event) => setMontant(event.target.value)} inputMode="decimal" placeholder="15498513,39" />
          </Field>
          <Field id="vg-date" label="Date annoncée">
            <Input id="vg-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
        </div>
        <div className="flex flex-col gap-2 rounded-md border p-3">
          <Field id="vg-pdf" label="Importer le PDF de la banque (« Liste des transactions »)">
            <input id="vg-pdf" type="file" accept="application/pdf,.pdf" disabled={pending} onChange={(event) => { importPdf(event.target.files?.[0]); event.target.value = ""; }} className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-card file:px-3 file:py-1.5 file:text-sm" />
          </Field>
          <Field id="vg-detail" label="Détail du payeur (facultatif) : collez les montants de chaque virement, un par ligne">
            <textarea id="vg-detail" rows={3} value={detail} onChange={(event) => setDetail(event.target.value)} className="w-full rounded-md border border-input bg-card px-3 py-2 font-mono text-xs" placeholder={"11 101 511,79\n825 782,65\n254 367,03"} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={matchDetail} disabled={!detail.trim()}>
              Rapprocher chaque virement
            </Button>
            <span className="text-xs text-muted-foreground">Chaque montant est rapproché d&apos;une facture, ou d&apos;un groupe de factures, en attente.</span>
          </div>
          {matchNote ? <Notice tone={matchNote.tone}>{matchNote.text}</Notice> : null}
        </div>
        {suggestions.length > 0 ? (
          <div className="flex flex-col gap-2 rounded-md border border-primary/40 p-3" aria-live="polite">
            <p className="text-sm font-medium">
              {suggestions[0]?.exact ? "Combinaison de factures trouvée pour ce montant" : "Aucun compte exact : combinaisons proches, à vérifier"}
              {suggestions.length > 1 ? ` (${suggestions.length} possibilités, vérifiez avec le détail du payeur)` : ""}
            </p>
            {suggestions.map((suggestion, index) => (
              <div key={suggestion.ids.join("|")} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">
                    {index + 1}. {suggestion.ids.length} facture(s) · {formatDA(suggestion.total)}
                    {suggestion.gap !== 0 ? ` (écart ${formatDA(Math.abs(suggestion.gap))})` : ""}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{suggestion.ids.map(label).join(" · ")}</span>
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => applySuggestion(suggestion.ids)}>
                  Utiliser
                </Button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="vg-client" label="Client">
            <NativeSelect id="vg-client" value={client} onChange={(event) => setClient(event.target.value)}>
              <option value="">Tous les clients</option>
              {clients.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="vg-search" label="Rechercher une facture">
            <Input id="vg-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="N°, libellé…" />
          </Field>
        </div>
        <div className="max-h-64 overflow-y-auto rounded-md border">
          {visible.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Aucune facture en attente pour cette recherche.</p>
          ) : (
            <ul className="divide-y">
              {visible.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                  <input type="checkbox" id={`vg-${item.id}`} checked={picked.has(item.id)} onChange={() => toggle(item.id)} className="size-4" />
                  <label htmlFor={`vg-${item.id}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate font-medium">
                      {item.tiers} · {item.numero || "sans n°"}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.libelle} · {formatDate(item.dateFacture)}
                    </span>
                  </label>
                  {picked.has(item.id) ? (
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={picked.get(item.id) ?? 1}
                      onChange={(event) => setGroup(item.id, Number(event.target.value))}
                      className="h-8 w-14 rounded-md border border-input bg-card px-2 text-center text-sm"
                      aria-label={`Numéro du virement pour ${item.numero || item.tiers}`}
                      title="Numéro du virement"
                    />
                  ) : null}
                  <span className="font-medium tabular-nums">{formatDA(item.montant)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {groups.length > 1 ? (
          <ul className="rounded-md border p-3 text-xs">
            {groups.map((group) => {
              const items = chosen.filter((item) => (picked.get(item.id) ?? 1) === group);
              return (
                <li key={group} className="flex justify-between gap-4">
                  <span>
                    Virement {group} · {items.length} facture(s)
                  </span>
                  <span className="tabular-nums">{formatDA(Math.round(items.reduce((sum, item) => sum + item.montant, 0) * 100) / 100)}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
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
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          <Button onClick={submit} disabled={pending || !balanced || payeur.trim().length < 2}>
            <Landmark />
            Enregistrer le virement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Chèques remis à la banque, virements globaux à recevoir et factures qu'ils couvrent, en attente du rapprochement du relevé. */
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
    <section className="mb-4 rounded-lg border bg-card p-4" aria-label="Chèques en remise et virements à recevoir">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Chèques en remise et virements à recevoir</h2>
          <p className="text-xs text-muted-foreground">
            {open.length > 0 ? `${open.length} chèque(s) ou virement(s) en route pour ${formatDA(openTotal)}, en attente du relevé.` : "Rien en route pour le moment."}
          </p>
        </div>
        {canEdit ? <NewRemiseDialog candidates={candidates} today={today} /> : null}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {shown.length > 0 ? (
        <div className="mt-3 overflow-x-auto rounded-md border">
          <table className="w-full min-w-max text-sm">
            <thead className="bg-muted/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2" aria-label="Détail" />
                <th className="px-2 py-2 text-left">Chèque n° / virement</th>
                <th className="px-2 py-2 text-left">Banque / payeur</th>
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
                      <button type="button" className="flex items-center" aria-expanded={isOpen} aria-label={`Détail de ${remise.numero}`} onClick={(event) => { event.stopPropagation(); toggle(remise.id); }}>
                        {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
                    </td>
                    <td className="px-2 py-2 font-semibold">{remise.mode === "virement" ? <Landmark className="mr-1 inline size-3" /> : null}{remise.numero}</td>
                    <td className="px-2 py-2">{remise.mode === "virement" ? remise.payeur || "payeur ?" : remise.banque || "banque ?"}</td>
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
                              Retirer (rejet ou erreur)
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
