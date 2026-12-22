"use client";

import { useState } from "react";
import { HrEntryDialog } from "@/features/hr/components/hr-entry-dialog";

/** Propriétés d'une case de la synthèse mensuelle qui permet d'ajouter une saisie. */
export interface HrAddCellProps {
  /** Montant affiché dans la case (déjà formaté). */
  label: string;
  /** Mois de la case (`AAAA-MM`), proposé dans la saisie. */
  mois: string;
  /** Nature proposée dans la saisie (selon la colonne de la case). */
  nature: string;
  beneficiaries: string[];
  today: string;
}

/** Case à 0 de la synthèse mensuelle : un clic ouvre la saisie RH avec le mois et la nature de la case déjà choisis. */
export function HrAddCell({ label, mois, nature, beneficiaries, today }: Readonly<HrAddCellProps>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Aucune saisie : cliquer pour en ajouter" className="rounded px-1 text-muted-foreground hover:bg-primary/10 hover:text-primary hover:underline">
        {label}
      </button>
      <HrEntryDialog open={open} onOpenChange={setOpen} beneficiaries={beneficiaries} today={today} defaults={{ mois, nature }} />
    </>
  );
}
