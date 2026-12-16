"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addAgenceToProductionAction } from "@/app/actions/caar-actions";
import { Notice } from "@/components/common/notice";
import { NewAgencyRow } from "@/features/caar/components/caar-importer";
import { RESEAU_LABELS, reseauSucc, type ReseauSucc } from "@/features/caar/data/reseau";
import { formatDA } from "@/utils/format";

/** Agence du fichier qui n'est pas dans la succursale : d'une autre succursale ou absente du réseau. */
export interface ProductionReseauEntry {
  agence: string;
  nom: string;
  succ: string | null;
  n: number;
  prime: number;
}

/**
 * Agences du fichier hors de la succursale. Pour une agence absente du réseau, la ligne permet de l'ajouter tout de suite
 * (succursale, agence directe ou agent agréé, nom) : la production est alors mise à jour, sans rien signaler à la succursale.
 */
export function ProductionReseauTable({ productionId, succursale, entries, canEdit }: Readonly<{ productionId: string; succursale: string; entries: ProductionReseauEntry[]; canEdit: boolean }>): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function add(code: string, succ: ReseauSucc, type: "AGD" | "AGA", directeur: string): void {
    setError(null);
    startTransition(async () => {
      const result = await addAgenceToProductionAction({ productionId, code, succ, type, directeur });
      if (!result.success) setError(result.error);
      else router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="overflow-auto rounded-lg border bg-card">
        <ul className="divide-y">
          {entries.map((entry) => (
            <li key={entry.agence} className="flex flex-col gap-2 px-3 py-2 text-sm">
              {entry.succ === null && canEdit ? (
                <NewAgencyRow code={entry.agence} lignes={entry.n} defaultSucc={reseauSucc(succursale)} disabled={pending} onAdd={add} />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {entry.agence} <span className="font-normal text-muted-foreground">({entry.n} ligne{entry.n > 1 ? "s" : ""})</span>
                  </span>
                  <span>{entry.succ ? (RESEAU_LABELS[entry.succ as ReseauSucc] ?? entry.succ) : "Absente du réseau"}</span>
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span>{entry.nom || "Directeur / agent non renseigné"}</span>
                <span className="tabular-nums">Prime nette {formatDA(entry.prime)}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
