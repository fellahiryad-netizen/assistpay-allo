"use client";

import { useState, useTransition, type FormEvent } from "react";
import { correctBatchLineAction } from "@/app/actions/transfer-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatRib, ribKey, ribParts } from "@/features/transfers/services/rib";

/** Propriétés de la correction du RIB d'une ligne. */
export interface LineRibDialogProps {
  batchId: string;
  row: number;
  beneficiaire: string;
  /** RIB actuel de la ligne (20 chiffres). */
  current: string;
}

/** Correction proposée automatiquement : un compte CCP (007) a toujours l'agence 99999, la clé est recalculée. */
function suggestion(current: string): string | null {
  const parts = ribParts(current);
  if (!parts || parts.banque !== "007" || parts.agence === "99999") return null;
  return `${parts.banque}99999${parts.compte}${String(ribKey("99999", parts.compte)).padStart(2, "0")}`;
}

/** Corriger le RIB d'une ligne bloquée d'un envoi de virements, avec le motif de la correction. */
export function LineRibDialog({ batchId, row, beneficiaire, current }: Readonly<LineRibDialogProps>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(suggestion(current) ?? current);
  const [motif, setMotif] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const digits = value.replace(/\D/g, "");
  const parts = ribParts(digits);
  const expected = parts ? String(ribKey(parts.agence, parts.compte)).padStart(2, "0") : null;
  const proposed = suggestion(current);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await correctBatchLineAction({ id: batchId, row, rib: digits, motif });
      if (result.success) setOpen(false);
      else setError(result.error);
    });
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Corriger le RIB
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Corriger le RIB de {beneficiaire || `la ligne ${row}`}</DialogTitle>
            <DialogDescription>
              RIB actuel : <span className="font-mono">{formatRib(current)}</span>. La correction s&apos;applique à cette ligne de l&apos;envoi ; le changement dans le référentiel des RIB reste à valider par un administrateur.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-3">
            {proposed ? (
              <div className="rounded-md border bg-muted/40 p-3 text-sm">
                <p>
                  Un compte CCP a toujours l&apos;agence 99999. Correction proposée : <span className="font-mono font-medium">{formatRib(proposed)}</span> (la clé est recalculée).
                </p>
                <Button type="button" size="sm" variant="ghost" className="mt-1" onClick={() => setValue(proposed)}>
                  Utiliser cette correction
                </Button>
              </div>
            ) : null}
            <Field
              id="line-rib"
              label="Nouveau RIB (20 chiffres)"
              hint={digits.length !== 20 ? `${digits.length} / 20 chiffres` : parts && parts.cle === expected ? "Clé correcte" : `Clé incorrecte : ${parts?.cle ?? ""} au lieu de ${expected ?? ""}`}
            >
              <Input id="line-rib" value={value} onChange={(event) => setValue(event.target.value)} inputMode="numeric" className="font-mono" required />
            </Field>
            <Field id="line-motif" label="Motif de la correction (obligatoire)" hint="Exemple : agence CCP mal saisie, le prestataire a changé de compte…">
              <textarea id="line-motif" value={motif} onChange={(event) => setMotif(event.target.value)} rows={2} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm" required minLength={5} />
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
              <Button type="submit" disabled={pending || digits.length !== 20 || parts?.cle !== expected || motif.trim().length < 5}>
                Enregistrer la correction
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
