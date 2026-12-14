"use client";

import { useState, useTransition, type FormEvent } from "react";
import { EyeOff, FilePlus2, Link2, Undo2 } from "lucide-react";
import { assignCandidatesAction, assignCaatAction, assignCaatMonthsAction, assignLineAction, createInvoiceFromLineAction, detachLineAction, ignoreLineAction, reopenLineAction } from "@/app/actions/statement-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PARTNERS, guessPartner, partnerConfig, sameBranch, type PartnerKey, type ProductKey } from "@/features/statement/lib/partner-choice";
import { MONTHS_FR } from "@/utils/dates";
import type { AssignCandidate, StatementLineDTO } from "@/features/statement/types";
import { round2 } from "@/utils/amounts";
import { formatDA, formatDate } from "@/utils/format";

/** Propriétés des actions sur une ligne du relevé. */
export interface LineActionsProps {
  line: StatementLineDTO;
  categories: string[];
}

/** Actions sur une ligne : affecter à des factures, ajouter au suivi, ignorer, remettre à traiter. */
export function LineActions({ line, categories }: Readonly<LineActionsProps>): React.JSX.Element {
  const [dialog, setDialog] = useState<"assign" | "create" | "ignore" | null>(null);
  const [candidates, setCandidates] = useState<AssignCandidate[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [partenaire, setPartenaire] = useState<PartnerKey | null>(null);
  const [produit, setProduit] = useState<ProductKey>("Assistance");
  const [succursale, setSuccursale] = useState("");
  const [caatPeriod, setCaatPeriod] = useState("");
  const [caatMonths, setCaatMonths] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const keyOf = (candidate: AssignCandidate): string => `${candidate.invoiceId}:${candidate.part}`;

  /** Recherche les factures : sans choix, toutes ; avec un partenaire, seulement celles du partenaire, du produit et de la succursale choisis. */
  function load(q: string, preselect: boolean, choice?: { partenaire: PartnerKey; produit: ProductKey; succursale: string }, initial = false): void {
    setError(null);
    startTransition(async () => {
      const guided = choice && partnerConfig(choice.partenaire);
      const result = await assignCandidatesAction({
        lineId: line.id,
        q,
        ...(choice && guided
          ? { partenaire: choice.partenaire, ...(guided.products.length > 0 ? { produit: guided.products.length > 1 ? choice.produit : guided.products[0] } : {}), ...(guided.branches.length > 0 && choice.succursale ? { succursale: choice.succursale } : {}) }
          : {}),
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      if (line.sens === "CREDIT" && !choice && initial) {
        // Première ouverture d'un virement reçu : on propose le partenaire, le produit et la succursale de la facture au même montant.
        const exact = result.data.find((candidate) => candidate.exact);
        const first: PartnerKey | null = exact?.partenaire ?? guessPartner(line.libelle);
        if (first) {
          const config = partnerConfig(first);
          const branch = exact ? config.branches.find((option) => sameBranch(exact.branche, option.value))?.value ?? "" : "";
          const product: ProductKey = exact && config.products.includes(exact.produit) ? exact.produit : "Assistance";
          setPartenaire(first);
          setProduit(product);
          setSuccursale(branch);
          if (config.branches.length === 0 || branch) {
            load("", true, { partenaire: first, produit: product, succursale: branch });
            return;
          }
        }
        setCandidates(null);
        setSelected(new Set());
        return;
      }
      setCandidates(result.data);
      if (preselect) {
        const exact = result.data.find((candidate) => candidate.exact);
        setSelected(exact ? new Set([keyOf(exact)]) : new Set());
      }
    });
  }

  /** Change le partenaire, le produit ou la succursale : la liste est rechargée avec ce seul choix. */
  function choose(next: { partenaire: PartnerKey; produit: ProductKey; succursale: string }): void {
    setPartenaire(next.partenaire);
    setProduit(next.produit);
    setSuccursale(next.succursale);
    setSelected(new Set());
    const config = partnerConfig(next.partenaire);
    if (config.branches.length > 0 && !next.succursale) {
      setCandidates(null);
      return;
    }
    load("", true, next);
  }

  /** Mois proposés pour un règlement CAAT : les 24 derniers mois jusqu'à celui de la ligne, le mois précédant le paiement étant présélectionné. */
  const caatPeriods = (() => {
    const base = new Date(`${String(line.date).slice(0, 10)}T12:00:00Z`);
    const list: string[] = [];
    for (let back = -1; back < 24; back += 1) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - back, 1));
      list.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    }
    return list;
  })();
  const caatLabel = (period: string): string => `${MONTHS_FR[Number(period.slice(5, 7)) - 1] ?? ""} ${period.slice(0, 4)}`;

  function confirmCaat(): void {
    const period = caatPeriod || caatPeriods[1] || "";
    startTransition(async () => {
      const result = await assignCaatAction({ lineId: line.id, succursale, period });
      if (result.success) setDialog(null);
      else setError(result.error);
    });
  }

  function confirmCaatMonths(): void {
    const months = Object.entries(caatMonths).map(([period, amount]) => {
      const montant = Number(amount.replace(/\s/g, "").replace(",", "."));
      return amount.trim() && Number.isFinite(montant) ? { period, montant } : { period };
    });
    startTransition(async () => {
      const result = await assignCaatMonthsAction({ lineId: line.id, succursale, months });
      if (result.success) {
        setDialog(null);
        setCaatMonths({});
      } else setError(result.error);
    });
  }

  function openAssign(): void {
    setDialog("assign");
    setSelected(new Set());
    setCandidates(null);
    setSearch("");
    setPartenaire(null);
    setProduit("Assistance");
    setSuccursale("");
    load("", true, undefined, true);
  }

  function runSearch(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    load(search, false, partenaire && line.sens === "CREDIT" ? { partenaire, produit, succursale } : undefined);
  }

  function confirmAssign(): void {
    if (!candidates) return;
    const items = candidates.filter((candidate) => selected.has(keyOf(candidate))).map((candidate) => ({ invoiceId: candidate.invoiceId, part: candidate.part, paid: candidate.paid }));
    startTransition(async () => {
      const result = await assignLineAction({ lineId: line.id, items });
      if (result.success) setDialog(null);
      else setError(result.error);
    });
  }

  function submitCreate(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await createInvoiceFromLineAction({
        lineId: line.id,
        categorie: String(form.get("categorie") ?? ""),
        tiers: String(form.get("tiers") ?? ""),
        numero: String(form.get("numero") ?? ""),
        libelle: String(form.get("libelle") ?? ""),
        nature: String(form.get("nature") ?? ""),
      });
      if (result.success) setDialog(null);
      else setError(result.error);
    });
  }

  function submitIgnore(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      const motif = String(form.get("motif") ?? "") as "frais_bancaires" | "echange_interne" | "autre";
      const result = await ignoreLineAction({ lineId: line.id, motif, note: String(form.get("note") ?? "") });
      if (result.success) setDialog(null);
      else setError(result.error);
    });
  }

  function simple(action: (id: string) => Promise<{ success: boolean; error?: string }>): void {
    setError(null);
    startTransition(async () => {
      const result = await action(line.id);
      if (!result.success) setError(result.error ?? "Action impossible.");
    });
  }

  function detach(): void {
    if (!window.confirm("Détacher ce virement ? Les factures reliées repassent « en attente » et la ligne revient à traiter.")) return;
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await detachLineAction(line.id);
      if (!result.success) setError(result.error);
      else setNotice(`${result.data.undone.length} facture(s) remise(s) en attente${result.data.kept.length ? ` · à vérifier : ${result.data.kept.join(" ; ")}` : ""}.`);
    });
  }

  const selectedTotal = round2((candidates ?? []).filter((candidate) => selected.has(keyOf(candidate))).reduce((sum, candidate) => sum + candidate.amount, 0));
  const gap = round2(line.montant - selectedTotal);

  if (line.status !== "A_TRAITER") {
    return line.status === "IGNORE" ? (
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => simple(reopenLineAction)}>
        <Undo2 />
        Remettre à traiter
      </Button>
    ) : line.status === "RAPPROCHE" || line.status === "DEJA" ? (
      <div className="flex flex-col items-end gap-1">
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={detach}>
          <Undo2 />
          Détacher l'affectation
        </Button>
        {error ? <p className="max-w-56 text-right text-xs text-destructive">{error}</p> : null}
        {notice ? <p className="max-w-56 text-right text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    ) : (
      <span />
    );
  }

  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      <Button type="button" size="sm" variant="outline" onClick={openAssign} disabled={pending}>
        <Link2 />
        Affecter
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setError(null);
          setDialog("create");
        }}
      >
        <FilePlus2 />
        Ajouter au suivi
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setError(null); setDialog("ignore"); }}>
        <EyeOff />
        Ignorer
      </Button>
      {error && dialog === null ? (
        <p role="alert" className="w-full text-right text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}

      <Dialog open={dialog === "assign"} onOpenChange={(open) => setDialog(open ? "assign" : null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Affecter ce paiement</DialogTitle>
            <DialogDescription>
              {formatDate(line.date)} · {formatDA(line.montant)} · {line.libelle}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={runSearch} className="flex gap-2" role="search">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Chercher : montant, succursale, nom ou n° de facture…"
              aria-label="Chercher une facture à affecter"
            />
            <Button type="submit" variant="outline" disabled={pending}>
              Chercher
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            {line.sens === "CREDIT" ? "La recherche reste dans le partenaire, la succursale et le produit choisis ci-dessous." : "La recherche porte sur les factures en attente et sur celles déjà réglées."}
          </p>
          {line.sens === "CREDIT" ? (
            <div className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3">
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">1. Partenaire qui a payé</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Partenaire">
                  {PARTNERS.map((partner) => (
                    <Button
                      key={partner.key}
                      type="button"
                      size="sm"
                      variant={partenaire === partner.key ? "default" : "outline"}
                      aria-pressed={partenaire === partner.key}
                      onClick={() => choose({ partenaire: partner.key, produit: partner.products.includes(produit) ? produit : "Assistance", succursale: partner.key === partenaire ? succursale : "" })}
                    >
                      {partner.label}
                    </Button>
                  ))}
                </div>
              </div>
              {partenaire && partnerConfig(partenaire).branches.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">2. Succursale {partenaire}</p>
                  <NativeSelect value={succursale} onChange={(event) => choose({ partenaire, produit, succursale: event.target.value })} aria-label={`Succursale ${partenaire}`}>
                    <option value="">Choisir la succursale…</option>
                    {partnerConfig(partenaire).branches.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              ) : null}
              {partenaire && partnerConfig(partenaire).products.length > 1 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">{partnerConfig(partenaire).branches.length > 0 ? "3" : "2"}. Produit</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Produit">
                    {partnerConfig(partenaire).products.map((product) => (
                      <Button key={product} type="button" size="sm" variant={produit === product ? "default" : "outline"} aria-pressed={produit === product} onClick={() => choose({ partenaire, produit: product, succursale })}>
                        {product === "BDG" ? "BDG (débours et frais de gestion)" : "Assistance"}
                      </Button>
                    ))}
                  </div>
                  {produit === "BDG" ? (
                    <p className="text-xs text-muted-foreground">Une facture BDG a deux lignes : le débours et les frais de gestion. Cochez celle que ce virement règle, ou les deux s'il les regroupe.</p>
                  ) : null}
                </div>
              ) : null}
              {!partenaire ? <p className="text-xs text-muted-foreground">Choisissez d'abord le partenaire : la liste ne montrera que ses factures.</p> : null}
            </div>
          ) : null}
          {line.sens === "CREDIT" && partenaire === "CAAT" && produit === "Assistance" && succursale ? (
            <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3">
              <p className="text-sm font-medium">Assistance CAAT (avance 90 %) : mois concerné pour la succursale {succursale === "Sud" ? "Sud (Ghardaïa)" : succursale}</p>
              <div className="flex flex-wrap items-end gap-2">
                <NativeSelect value={caatPeriod || caatPeriods[1] || ""} onChange={(event) => setCaatPeriod(event.target.value)} aria-label="Mois concerné">
                  {caatPeriods.map((value) => (
                    <option key={value} value={value}>
                      {caatLabel(value)}
                    </option>
                  ))}
                </NativeSelect>
                <Button type="button" variant="outline" disabled={pending} onClick={confirmCaat}>
                  Affecter à cette avance CAAT
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Si la ligne d'avance de ce mois n'existe pas encore, elle est créée, puis réglée avec ce paiement.</p>
              <details className="rounded-md border bg-card p-2">
                <summary className="cursor-pointer text-sm font-medium">Virement global : plusieurs mois pour cette succursale</summary>
                <p className="mt-2 text-xs text-muted-foreground">
                  Cochez les mois réglés par ce virement (la succursale est celle choisie ci-dessus). Le montant d'un mois n'est à saisir que si son avance est à 0 DA ; une seule peut rester vide, elle reçoit le reste.
                </p>
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {caatPeriods.slice(0, 12).map((value) => (
                    <li key={value} className="flex items-center gap-2 text-sm">
                      <label className="flex flex-1 cursor-pointer items-center gap-2">
                        <Checkbox
                          checked={value in caatMonths}
                          onChange={(event) =>
                            setCaatMonths((current) => {
                              const next = { ...current };
                              if (event.target.checked) next[value] = "";
                              else delete next[value];
                              return next;
                            })
                          }
                        />
                        {caatLabel(value)}
                      </label>
                      {value in caatMonths ? (
                        <Input
                          className="h-8 w-32"
                          inputMode="decimal"
                          placeholder="Montant (DA)"
                          aria-label={`Montant de ${caatLabel(value)}`}
                          value={caatMonths[value] ?? ""}
                          onChange={(event) => setCaatMonths((current) => ({ ...current, [value]: event.target.value }))}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
                <Button type="button" variant="outline" size="sm" className="mt-2" disabled={pending || Object.keys(caatMonths).length === 0} onClick={confirmCaatMonths}>
                  Affecter aux mois cochés
                </Button>
              </details>
            </div>
          ) : null}
          {candidates === null && line.sens === "CREDIT" && (!partenaire || (partnerConfig(partenaire).branches.length > 0 && !succursale)) ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{error ?? (!partenaire ? "Choisissez le partenaire pour voir ses factures." : "Choisissez la succursale pour voir ses factures.")}</p>
          ) : candidates === null ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{error ?? "Recherche des factures en attente…"}</p>
          ) : candidates.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {line.sens === "CREDIT" && partenaire ? "Aucune facture pour ce choix. Changez le partenaire, la succursale ou le produit, ou utilisez « Ajouter au suivi »." : "Aucune facture trouvée. Modifiez la recherche ou utilisez « Ajouter au suivi »."}
            </p>
          ) : (
            <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
              {candidates.map((candidate) => {
                const key = keyOf(candidate);
                return (
                  <li key={key}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                      <Checkbox
                        checked={selected.has(key)}
                        onChange={(event) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(key);
                            else next.delete(key);
                            return next;
                          })
                        }
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {candidate.label}
                        {candidate.paid ? <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">déjà réglée</span> : null}
                      </span>
                      <span className={candidate.exact ? "font-semibold text-success tabular-nums" : "tabular-nums"}>{formatDA(candidate.amount)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-sm">
            Sélection : <b className="tabular-nums">{formatDA(selectedTotal)}</b>
            {selected.size && Math.abs(gap) > 0.5 ? (
              <span className="text-muted-foreground"> · écart {formatDA(gap)}{gap < 0 ? " (la dernière facture sera réglée en partie)" : ""}</span>
            ) : null}
          </p>
          {error && candidates !== null ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={confirmAssign} disabled={pending || selected.size === 0}>
              {candidates?.some((candidate) => selected.has(keyOf(candidate)) && !candidate.paid) ? "Affecter et marquer réglé" : "Relier à ces factures déjà réglées"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "ignore"} onOpenChange={(open) => setDialog(open ? "ignore" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ignorer cette ligne</DialogTitle>
            <DialogDescription>
              {formatDate(line.date)} · {formatDA(line.montant)} · {line.libelle}. Le motif est conservé pour pouvoir relire les lignes ignorées.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitIgnore} className="grid grid-cols-1 gap-3">
            <Field id={`i-motif-${line.id}`} label="Motif">
              <NativeSelect id={`i-motif-${line.id}`} name="motif" defaultValue="frais_bancaires">
                <option value="frais_bancaires">Frais bancaires</option>
                <option value="echange_interne">Échange interne entre comptes</option>
                <option value="autre">Autre (à préciser)</option>
              </NativeSelect>
            </Field>
            <Field id={`i-note-${line.id}`} label="Précision (obligatoire pour « Autre »)">
              <Input id={`i-note-${line.id}`} name="note" maxLength={200} />
            </Field>
            {error ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending}>
                Ignorer la ligne
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "create"} onOpenChange={(open) => setDialog(open ? "create" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter ce paiement au suivi</DialogTitle>
            <DialogDescription>
              {line.sens === "CREDIT" ? "Encaissement" : "Décaissement"} du {formatDate(line.date)} · {formatDA(line.montant)} — enregistré « réglé » à cette date.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id={`c-cat-${line.id}`} label="Catégorie">
              <Input id={`c-cat-${line.id}`} name="categorie" list={`c-cats-${line.id}`} required />
            </Field>
            <datalist id={`c-cats-${line.id}`}>
              {categories.map((categorie) => (
                <option key={categorie} value={categorie} />
              ))}
            </datalist>
            <Field id={`c-tiers-${line.id}`} label="Tiers">
              <Input id={`c-tiers-${line.id}`} name="tiers" required />
            </Field>
            <Field id={`c-num-${line.id}`} label="N° de facture (facultatif)">
              <Input id={`c-num-${line.id}`} name="numero" />
            </Field>
            <Field id={`c-nat-${line.id}`} label="Nature">
              <Input id={`c-nat-${line.id}`} name="nature" defaultValue={line.sens === "DEBIT" ? "Charge" : "Production Assistance"} />
            </Field>
            <Field id={`c-lib-${line.id}`} label="Libellé" className="sm:col-span-2">
              <Input id={`c-lib-${line.id}`} name="libelle" defaultValue={line.libelle} />
            </Field>
            {error ? (
              <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
                {error}
              </p>
            ) : null}
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending}>
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
