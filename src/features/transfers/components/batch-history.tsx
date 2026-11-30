import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { DeleteRejected } from "@/features/transfers/components/delete-rejected";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { TransferBatchDTO } from "@/features/transfers/types";
import { round2 } from "@/utils/amounts";
import { MONTHS_FR } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";
import { upperPlain } from "@/utils/text";

const STATUS: Readonly<Record<string, { label: string; variant: "success" | "warning" | "destructive" | "muted" }>> = {
  valide: { label: "Validé", variant: "success" },
  attente: { label: "En attente", variant: "warning" },
  rejete: { label: "Rejeté", variant: "destructive" },
};

/** Rang du mois (1 à 12) d'un envoi, quelle que soit la casse ou l'accentuation ; 0 si inconnu. */
export function monthRank(mois: string): number {
  const key = upperPlain(mois).trim();
  const index = MONTHS_FR.findIndex((name) => upperPlain(name) === key || key.startsWith(upperPlain(name)));
  return index + 1;
}

/** Historique des envois de virements, classés du plus récent au plus ancien et regroupés par mois. */
export function BatchHistory({ batches, canEdit = false }: Readonly<{ batches: TransferBatchDTO[]; canEdit?: boolean }>): React.JSX.Element {
  const sorted = [...batches].sort((a, b) => (b.annee ?? 0) - (a.annee ?? 0) || monthRank(b.mois) - monthRank(a.mois) || b.updatedAt.localeCompare(a.updatedAt));
  const groups: Array<{ key: string; label: string; items: TransferBatchDTO[] }> = [];
  for (const batch of sorted) {
    const key = `${batch.annee ?? ""}-${monthRank(batch.mois)}`;
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(batch);
    else groups.push({ key, label: `${batch.mois || "Mois non précisé"} ${batch.annee ?? ""}`.trim(), items: [batch] });
  }
  return (
    <div className="rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Envoi</TableHead>
            <TableHead className="hidden md:table-cell">Activité</TableHead>
            <TableHead className="text-right">Débit</TableHead>
            <TableHead className="hidden text-right lg:table-cell">Écart</TableHead>
            <TableHead className="text-right">Virements</TableHead>
            <TableHead>Statut</TableHead>
            <TableHead className="hidden md:table-cell">Relevé</TableHead>
            {canEdit ? <TableHead className="text-right">Rejet</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.flatMap((group) => [
            <TableRow key={`h-${group.key}`} className="bg-muted/60 hover:bg-muted/60">
              <TableCell colSpan={canEdit ? 8 : 7} className="py-2 text-sm font-semibold">
                {group.label}
                <span className="ml-3 text-xs font-normal text-muted-foreground">
                  {group.items.length} envoi(s) · {formatDA(round2(group.items.reduce((sum, item) => sum + item.debit, 0)))} · {group.items.reduce((sum, item) => sum + item.nb, 0)} virements
                </span>
              </TableCell>
            </TableRow>,
            ...group.items.map((batch) => {
              const status = STATUS[batch.status] ?? { label: batch.status || "—", variant: "muted" as const };
              const gap = round2(batch.debit - batch.credit);
              return (
                <TableRow key={batch.id}>
                  <TableCell>
                    <Link href={`/virements/${batch.id}`} className="font-medium hover:underline">
                      {batch.ref || batch.fichier}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{batch.src === "consolide" ? "consolidé" : batch.fichier}</span>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{batch.produit}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{formatDA(batch.debit)}</TableCell>
                  <TableCell className={gap ? "hidden text-right text-destructive lg:table-cell" : "hidden text-right text-muted-foreground lg:table-cell"}>{gap ? formatDA(gap) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{batch.nb}</TableCell>
                  <TableCell>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </TableCell>
                  <TableCell className="hidden text-xs md:table-cell">{batch.statement ? `${formatDate(batch.statement.date)} (${batch.statement.status === "A_TRAITER" ? "à rapprocher" : "rapproché"})` : "—"}</TableCell>
                  {canEdit ? (
                    <TableCell className="text-right">
                      {batch.status === "rejete" ? (
                        <DeleteRejected ids={[batch.id]} label="Supprimer" confirmText={`Supprimer définitivement l'envoi rejeté « ${batch.ref || batch.fichier} » (${formatDA(batch.debit)}) ? Cette action est irréversible.`} />
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            }),
          ])}
        </TableBody>
      </Table>
    </div>
  );
}
