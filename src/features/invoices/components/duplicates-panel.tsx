"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Pencil, Trash2 } from "lucide-react";
import { requestDeletionAction } from "@/app/actions/deletion-actions";
import { ignoreDuplicateAction, restoreDuplicatesAction } from "@/app/actions/duplicate-actions";
import { setInvoiceStatusAction } from "@/app/actions/invoice-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { DuplicateCandidate, DuplicateGroup } from "@/features/invoices/lib/duplicates";
import { cn } from "@/utils/cn";
import { formatDA, formatDate } from "@/utils/format";

function Row({ item, keep, canDelete, canEdit, isAdmin, onDone }: Readonly<{ item: DuplicateCandidate; keep: boolean; canDelete: boolean; canEdit: boolean; isAdmin: boolean; onDone: (message: string | null) => void }>): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const paid = item.status === "REGLE";

  function cancel(): void {
    const link = item.liee ? "\n\nAttention : cette facture est liée à une demande de paiement ; vérifiez cette demande après l'annulation." : "";
    if (!window.confirm(`Annuler la facture ${item.numero || "sans numéro"} de ${item.tiers} (${formatDA(item.montant)}) ? Elle ne sera plus comptée (vous pourrez la remettre en attente).${link}`)) return;
    startTransition(async () => {
      const result = await setInvoiceStatusAction({ id: item.id, status: "ANNULE" });
      onDone(result.success ? null : result.error);
      if (result.success) router.refresh();
    });
  }
  function remove(): void {
    const text = isAdmin ? `Supprimer définitivement la facture ${item.numero || "sans numéro"} de ${item.tiers} (${formatDA(item.montant)}) ? Cette action est irréversible.` : `Demander la suppression de la facture ${item.numero || "sans numéro"} de ${formatDA(item.montant)} ? Un administrateur devra la valider.`;
    if (!window.confirm(text)) return;
    startTransition(async () => {
      const result = await requestDeletionAction({ kind: "facture", id: item.id, motif: "Doublon" });
      onDone(result.success ? (result.data.done ? null : "Demande de suppression envoyée : un administrateur doit la valider.") : result.error);
      if (result.success) router.refresh();
    });
  }

  return (
    <tr className={cn("border-t align-top", keep && "bg-muted/40")}>
      <td className="px-3 py-2">
        <Link href={`/factures/${item.id}`} className="font-medium underline-offset-2 hover:underline">{item.numero || "sans n°"}</Link>
        <span className="block text-xs text-muted-foreground">{item.libelle || "—"}</span>
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{formatDA(item.montant)}</td>
      <td className="px-3 py-2">{item.dateFacture ? formatDate(item.dateFacture) : "—"}</td>
      <td className="px-3 py-2">
        {paid ? <span className="font-medium">Réglée{item.dateOperation ? ` le ${formatDate(item.dateOperation)}` : ""}</span> : "En attente"}
        {keep ? <span className="block text-xs text-muted-foreground">Semble la bonne (seule réglée)</span> : null}
      </td>
      <td className="px-3 py-2 text-xs text-muted-foreground">{item.origine || "—"}<span className="block">saisie le {formatDate(item.creeLe)}</span></td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap justify-end gap-2">
          {canEdit ? (
            <Link href={`/factures/${item.id}/modifier`} className={buttonVariants({ size: "sm", variant: "outline" })}>
              <Pencil />
              Modifier
            </Link>
          ) : null}
          {canEdit && !paid ? (
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={cancel}>
              <Ban />
              Annuler
            </Button>
          ) : null}
          {canDelete && !paid ? (
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={remove}>
              <Trash2 />
              {isAdmin ? "Supprimer la demande" : "Demander la suppression"}
            </Button>
          ) : null}
          {paid ? <span className="text-xs text-muted-foreground">Réglée : à remettre en attente avant de la supprimer</span> : null}
        </div>
      </td>
    </tr>
  );
}

/** Liste des groupes de doublons possibles avec, pour chaque facture, l'annulation et la suppression. */
export function DuplicatesPanel({ groups, canDelete, canEdit, isAdmin, ignoredCount }: Readonly<{ groups: DuplicateGroup[]; canDelete: boolean; canEdit: boolean; isAdmin: boolean; ignoredCount: number }>): React.JSX.Element {
  const router = useRouter();
  const [pendingGroup, startGroup] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"" | "numero" | "montant">("");
  const shown = groups.filter((g) => (!onlyUrgent || g.urgent) && (!kind || g.kind === kind) && (!q || g.tiers.toLowerCase().includes(q.toLowerCase()) || g.items.some((i) => i.numero.toLowerCase().includes(q.toLowerCase()))));
  const sum = shown.reduce((s, g) => s + g.items.length, 0);

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-xs">
          Prestataire ou numéro
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" className="h-9 w-56 rounded-md border bg-background px-3 text-sm" />
        </label>
        <div className="flex gap-1" role="group" aria-label="Type de doublon">
          {([["", "Tous"], ["numero", "Même numéro"], ["montant", "Même montant et date"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn("rounded-full border px-3 py-1 text-sm", kind === k && "bg-primary text-primary-foreground")}>{l}</button>
          ))}
        </div>
        <label className="inline-flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyUrgent} onChange={(e) => setOnlyUrgent(e.target.checked)} /> Seulement avec une facture à régler
        </label>
        {ignoredCount > 0 && canEdit ? (
          <Button type="button" size="sm" variant="outline" disabled={pendingGroup} onClick={() => startGroup(async () => { const r = await restoreDuplicatesAction(); if (r.success) router.refresh(); else setError(r.error); })}>
            Remettre les {ignoredCount} groupe(s) écarté(s)
          </Button>
        ) : null}
        <p className="ml-auto text-sm text-muted-foreground">{shown.length} groupe(s) · {sum} facture(s) à vérifier</p>
      </Card>
      {error ? <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm font-medium text-destructive">{error}</p> : null}
      {shown.length === 0 ? <Card className="p-6 text-center text-sm text-muted-foreground">Aucun doublon détecté.</Card> : null}
      {shown.map((g) => (
        <div key={g.key} className="overflow-x-auto rounded-lg border">
          <div className="flex flex-wrap items-baseline justify-between gap-2 bg-muted/50 px-3 py-2">
            <span className="font-semibold">{g.tiers}</span>
            <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {g.reason}
              {g.complement ? <span className="rounded-full border px-2 py-0.5">Montants différents, toutes réglées : plutôt un complément</span> : !g.urgent ? <span className="rounded-full border px-2 py-0.5">Toutes réglées</span> : null}
              {canEdit ? (
                <Button type="button" size="sm" variant="outline" disabled={pendingGroup} onClick={() => { if (window.confirm(`Indiquer que ces factures de ${g.tiers} ne sont pas un doublon ? Le groupe ne sera plus proposé ni signalé.`)) startGroup(async () => { const r = await ignoreDuplicateAction({ key: g.key, label: `${g.tiers} – ${g.reason}` }); if (r.success) router.refresh(); else setError(r.error); }); }}>
                  Ce n&apos;est pas un doublon
                </Button>
              ) : null}
            </span>
          </div>
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-3 py-1.5">Facture</th>
                <th className="px-3 py-1.5 text-right">Montant</th>
                <th className="px-3 py-1.5">Date</th>
                <th className="px-3 py-1.5">État</th>
                <th className="px-3 py-1.5">Origine</th>
                <th className="px-3 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {g.items.map((item) => (
                <Row key={item.id} item={item} keep={g.keepId === item.id} canDelete={canDelete} canEdit={canEdit} isAdmin={isAdmin} onDone={setError} />
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
