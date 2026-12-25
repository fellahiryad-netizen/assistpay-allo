"use client";

import { useEffect, useState } from "react";
import { listRegulFilesAction } from "@/app/actions/regul-file-actions";
import { EXTRACTION_PREFIX } from "@/features/regul-files/lib/keep-files";
import { dateFr } from "@/features/regul/components/regul-format";
import type { RegulFileInfo } from "@/features/regul-files/services/regul-file-store";
import { withBasePath } from "@/lib/base-path";

const size = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);

/** Onglet « Fichiers conservés » : fichiers de production des régularisations 10 %, à retélécharger à tout moment. */
export function RegulFilesPanel({ produit, refreshKey }: Readonly<{ produit: "CAAT" | "CAAR"; refreshKey: number }>): React.JSX.Element {
  const [rows, setRows] = useState<RegulFileInfo[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    let alive = true;
    void listRegulFilesAction({ produit }).then((res) => {
      if (!alive) return;
      if (res.success) {
        setRows(res.data);
        setError("");
      } else setError(res.error);
    });
    return () => {
      alive = false;
    };
  }, [produit, refreshKey]);

  const needle = q.trim().toLowerCase();
  const shown = (rows ?? []).filter((r) => !needle || `${r.name} ${r.succursale} ${r.periode} ${r.uploadedBy}`.toLowerCase().includes(needle));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Chaque extraction Excel est conservée automatiquement dès que vous la téléchargez. Les fichiers de production déposés sont conservés quand vous enregistrez une régularisation dans le suivi.</p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (succursale, période, nom…)" className="w-72 rounded-md border bg-background px-3 py-1.5 text-sm" />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {rows === null && !error ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
      {rows && !shown.length ? <p className="rounded-md border p-4 text-sm text-muted-foreground">{rows.length ? "Aucun fichier ne correspond." : "Aucun fichier conservé pour le moment."}</p> : null}
      {shown.length ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Succursale</th>
                <th className="px-3 py-2 font-semibold">Période</th>
                <th className="px-3 py-2 font-semibold">Fichier</th>
                <th className="px-3 py-2 text-right font-semibold">Taille</th>
                <th className="px-3 py-2 font-semibold">Déposé par</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2 whitespace-nowrap">{dateFr(r.createdAt)}</td>
                  <td className="px-3 py-2">{r.succursale}</td>
                  <td className="px-3 py-2">
                    {r.periode.startsWith(EXTRACTION_PREFIX) ? (
                      <>
                        <span className="mr-1 rounded border px-1.5 py-0.5 text-xs font-semibold">Extraction</span>
                        {r.periode.slice(EXTRACTION_PREFIX.length)}
                      </>
                    ) : (
                      r.periode
                    )}
                  </td>
                  <td className="px-3 py-2 break-all">{r.name}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{size(r.size)}</td>
                  <td className="px-3 py-2">{r.uploadedBy}</td>
                  <td className="px-3 py-2 text-right">
                    <a href={withBasePath(`/api/regul/fichiers/${r.id}`)} className="rounded-md border px-3 py-1 text-xs font-medium hover:bg-muted">
                      Télécharger
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
