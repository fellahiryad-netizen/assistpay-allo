"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { proposeLineChangeAction } from "@/app/actions/transfer-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatRib } from "@/features/transfers/services/rib";
import type { ProviderChoice } from "@/features/transfers/types";

function outcome(applied: boolean, released: number): string {
  if (applied) return released ? `Modification appliquée. ${released} demande(s) de paiement libérée(s) pour un nouvel envoi.` : "Modification appliquée.";
  return "Demande enregistrée : elle sera appliquée quand un administrateur l'aura validée.";
}

/** Propriétés du dialogue d'ajout d'une ligne. */
export interface AddLineDialogProps {
  batchId: string;
  providers: readonly ProviderChoice[];
  isAdmin: boolean;
  onDone: (text: string) => void;
}

/** Demander l'ajout d'un prestataire (du référentiel) avec son montant dans un envoi déjà établi. */
export function AddLineDialog({ batchId, providers, isAdmin, onDone }: Readonly<AddLineDialogProps>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [ribId, setRibId] = useState("");
  const [montant, setMontant] = useState("");
  const [motif, setMotif] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const matches = useMemo(() => {
    const words = search.toUpperCase().split(/\s+/).filter(Boolean);
    return providers.filter((provider) => words.every((word) => provider.label.toUpperCase().includes(word) || provider.rib.includes(word))).slice(0, 8);
  }, [providers, search]);
  const chosen = providers.find((provider) => provider.id === ribId) ?? null;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await proposeLineChangeAction({ op: "ajouter", id: batchId, ribId, montant: Number(montant.replace(",", ".")), motif });
      if (result.success) {
        setOpen(false);
        setRibId("");
        setMontant("");
        setMotif("");
        setSearch("");
        onDone(outcome(result.data.applied, result.data.released));
      } else setError(result.error);
    });
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus />
        Ajouter une ligne
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter un virement à cet envoi</DialogTitle>
            <DialogDescription>{isAdmin ? "La ligne est ajoutée tout de suite." : "Votre demande est transmise aux administrateurs : l'envoi ne change qu'après leur validation."}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Field id="add-search" label="Prestataire (référentiel des RIB)">
              <Input id="add-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom ou RIB" autoComplete="off" />
            </Field>
            <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm">
              {matches.map((provider) => (
                <li key={provider.id}>
                  <button
                    type="button"
                    onClick={() => setRibId(provider.id)}
                    className={`w-full rounded-md border px-2 py-1.5 text-left hover:bg-muted ${provider.id === ribId ? "border-primary bg-primary/5" : ""}`}
                  >
                    <span className="font-medium">{provider.label}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{formatRib(provider.rib)}</span>
                  </button>
                </li>
              ))}
              {matches.length === 0 ? <li className="py-2 text-muted-foreground">Aucun prestataire trouvé. Ajoutez-le d&apos;abord dans le référentiel des RIB.</li> : null}
            </ul>
            {chosen ? (
              <p className="text-sm">
                Choisi : <span className="font-medium">{chosen.label}</span>
              </p>
            ) : null}
            <Field id="add-montant" label="Montant du virement (DA)">
              <Input id="add-montant" value={montant} onChange={(event) => setMontant(event.target.value)} inputMode="decimal" required />
            </Field>
            <Field id="add-motif" label="Motif de l'ajout (obligatoire)" hint="Exemple : demande de paiement reçue après la génération de l'état.">
              <textarea id="add-motif" value={motif} onChange={(event) => setMotif(event.target.value)} rows={2} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm" required minLength={5} />
            </Field>
            {error ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending || !ribId || !(Number(montant.replace(",", ".")) > 0) || motif.trim().length < 5}>
                {isAdmin ? "Ajouter la ligne" : "Envoyer la demande"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Propriétés du dialogue de retrait d'une ligne. */
export interface RemoveLineDialogProps {
  batchId: string;
  row: number;
  beneficiaire: string;
  isAdmin: boolean;
  onDone: (text: string) => void;
}

/** Demander le retrait d'une ligne d'un envoi déjà établi, avec le motif. */
export function RemoveLineDialog({ batchId, row, beneficiaire, isAdmin, onDone }: Readonly<RemoveLineDialogProps>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [motif, setMotif] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await proposeLineChangeAction({ op: "retirer", id: batchId, row, motif });
      if (result.success) {
        setOpen(false);
        setMotif("");
        onDone(outcome(result.data.applied, result.data.released));
      } else setError(result.error);
    });
  }

  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Minus />
        Retirer
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Retirer {beneficiaire || `la ligne ${row}`} de l&apos;envoi</DialogTitle>
            <DialogDescription>{isAdmin ? "La ligne est retirée tout de suite et le total est recalculé." : "Votre demande est transmise aux administrateurs : la ligne reste dans l'envoi jusqu'à leur validation."}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Field id="rm-motif" label="Motif du retrait (obligatoire)" hint="Exemple : virement déjà fait, prestataire à payer dans un autre envoi…">
              <textarea id="rm-motif" value={motif} onChange={(event) => setMotif(event.target.value)} rows={2} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm" required minLength={5} />
            </Field>
            {error ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending || motif.trim().length < 5}>
                {isAdmin ? "Retirer la ligne" : "Envoyer la demande"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
