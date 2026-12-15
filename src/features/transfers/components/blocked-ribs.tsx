import Link from "next/link";
import { LineRibDialog } from "@/features/transfers/components/line-rib-dialog";
import { formatRib } from "@/features/transfers/services/rib";
import type { BlockedRibLine } from "@/features/transfers/types";
import { formatDA } from "@/utils/format";

/** Lignes de virement à RIB incorrect ou bloquant, regroupées par envoi, avec la correction sur place. */
export function BlockedRibs({ items, canEdit }: Readonly<{ items: BlockedRibLine[]; canEdit: boolean }>): React.JSX.Element {
  const groups = new Map<string, BlockedRibLine[]>();
  for (const item of items) groups.set(item.batchId, [...(groups.get(item.batchId) ?? []), item]);
  return (
    <div className="flex flex-col gap-4">
      {[...groups.entries()].map(([batchId, lines]) => {
        const first = lines[0];
        return (
          <section key={batchId} className="rounded-md border">
            <header className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
              <span className="font-medium">{first?.ref || first?.fichier}</span>
              <span className="text-muted-foreground">
                {first?.mois} {first?.annee ?? ""} · {lines.length} ligne(s) à corriger
              </span>
              <Link href={`/virements/${batchId}`} className="ml-auto text-primary hover:underline">
                Ouvrir l&apos;envoi
              </Link>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Bénéficiaire</th>
                    <th className="px-3 py-2 text-left">RIB lu</th>
                    <th className="px-3 py-2 text-right">Montant</th>
                    <th className="px-3 py-2 text-left">Problème</th>
                    {canEdit ? <th className="px-3 py-2 text-left">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={`${line.batchId}-${line.row}`} className="border-t align-top">
                      <td className="px-3 py-2">
                        {line.nom} {line.prenom}
                        <span className="block text-xs text-muted-foreground">{line.adresse}</span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{formatRib(line.rib)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{Number.isNaN(line.montant) ? "—" : formatDA(line.montant)}</td>
                      <td className="px-3 py-2 text-xs font-medium text-destructive">
                        <ul className="flex flex-col gap-1">
                          {line.issues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      </td>
                      {canEdit ? (
                        <td className="px-3 py-2">
                          <LineRibDialog batchId={line.batchId} row={line.row} beneficiaire={`${line.nom} ${line.prenom}`.trim()} current={line.rib} />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
