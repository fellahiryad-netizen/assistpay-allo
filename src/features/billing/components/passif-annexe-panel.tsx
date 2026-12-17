"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { previewPassifAnnexeAction } from "@/app/actions/passif-actions";
import { FileDrop } from "@/components/common/file-drop";
import { Notice } from "@/components/common/notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { annexeTotals, type PassifDossier } from "@/features/billing/lib/passif-annexe";
import type { PassifPreview } from "@/features/billing/services/passif-annexe-service";
import { formatDA } from "@/utils/format";

/** Propriétés du panneau d'annexe. */
export interface PassifAnnexePanelProps {
  annexe: PassifDossier[] | undefined;
  issuedId?: string;
  editable: boolean;
  /** Reprend les dossiers retenus : l'éditeur met à jour l'annexe, le nombre de dossiers et le montant HT de la ligne. */
  onApply: (dossiers: PassifDossier[]) => void;
  onRemove: () => void;
}

/**
 * Détail des dossiers d'une refacturation de passifs : import du fichier Excel, contrôle des dossiers déjà refacturés
 * (ils sont écartés) et du total. L'annexe est rattachée à la facture et imprimée à la suite.
 */
export function PassifAnnexePanel({ annexe, issuedId, editable, onApply, onRemove }: Readonly<PassifAnnexePanelProps>): React.JSX.Element {
  const [preview, setPreview] = useState<PassifPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const current = annexe && annexe.length ? annexeTotals(annexe) : null;

  function choose(file: File): void {
    setPreview(null);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    if (issuedId) form.set("issuedId", issuedId);
    startTransition(async () => {
      const result = await previewPassifAnnexeAction(form);
      if (result.success) setPreview(result.data);
      else setError(result.error);
    });
  }

  const freshTotals = preview ? annexeTotals(preview.fresh) : null;
  return (
    <div className="flex flex-col gap-2 rounded-md border p-3">
      <p className="text-sm font-semibold">Détail des dossiers (annexe)</p>
      {current ? (
        <p className="text-sm">
          Annexe rattachée : <strong>{current.nb} dossiers</strong>, <strong className="tabular-nums">{formatDA(current.ht)} HT</strong>. Elle est imprimée avec la facture et ces dossiers ne pourront plus être refacturés.
          {issuedId ? (
            <>
              {" "}
              <Link href={`/api/facturation/${issuedId}/annexe`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Télécharger le détail Excel
              </Link>
            </>
          ) : null}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Aucun détail rattaché. Importez le fichier Excel des dossiers : le site écarte ceux déjà refacturés.</p>
      )}
      {editable ? (
        <>
          <FileDrop label="Déposer le détail Excel des dossiers" hint="Colonnes : N° dossier, date d'ouverture, police, agence, succursale, immatriculation, assuré, véhicule, nature, survenance, destination, prestation, km, montant HT" onFile={choose} disabled={pending} />
          {error ? <Notice tone="error">{error}</Notice> : null}
          {preview ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>
                Fichier lu : <strong>{preview.nb} dossiers</strong>, {formatDA(preview.ht)} HT
                {preview.fileTotal !== null ? ` (total du fichier : ${formatDA(preview.fileTotal)})` : ""}.
              </p>
              {!preview.controlOk ? <Notice tone="error">Le total du fichier ne correspond pas à la somme des lignes : vérifiez le fichier avant de continuer.</Notice> : null}
              {preview.already.length ? (
                <Notice tone="error">
                  {preview.already.length} dossier(s) déjà refacturé(s), écarté(s) :{" "}
                  {preview.already.slice(0, 8).map((item) => `${item.dos} (${item.facture})`).join(", ")}
                  {preview.already.length > 8 ? "…" : ""}
                </Notice>
              ) : null}
              {preview.warnings.map((warning) => (
                <p key={warning} className="text-muted-foreground">
                  {warning}
                </p>
              ))}
              {freshTotals && freshTotals.nb > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!preview.controlOk}
                    onClick={() => {
                      onApply(preview.fresh);
                      setPreview(null);
                    }}
                  >
                    Utiliser ces {freshTotals.nb} dossiers ({formatDA(freshTotals.ht)} HT)
                  </Button>
                </div>
              ) : (
                <Notice tone="info">Aucun nouveau dossier à refacturer dans ce fichier.</Notice>
              )}
            </div>
          ) : null}
          {current ? (
            <div>
              <Button type="button" size="sm" variant="outline" onClick={onRemove}>
                Retirer l&apos;annexe
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
