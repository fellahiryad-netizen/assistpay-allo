"use client";

import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { decideLineChangeAction } from "@/app/actions/transfer-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { BatchChange } from "@/features/transfers/lib/line-change";
import { formatRib } from "@/features/transfers/services/rib";
import { formatDA } from "@/utils/format";

/** Propriétés du suivi des demandes de modification d'un envoi. */
export interface LineChangesPanelProps {
  batchId: string;
  changes: readonly BatchChange[];
  isAdmin: boolean;
  /** Un envoi validé ne peut plus être modifié : les demandes en attente attendent sa remise en attente. */
  locked: boolean;
  onDone: (tone: "success" | "error", text: string) => void;
}

/** Demandes d'ajout ou de retrait de lignes : décision de l'administrateur (valider ou refuser) et historique. */
export function LineChangesPanel({ batchId, changes, isAdmin, locked, onDone }: Readonly<LineChangesPanelProps>): React.JSX.Element | null {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  if (changes.length === 0) return null;
  const sorted = [...changes].sort((a, b) => (a.statut === "attente" ? 0 : 1) - (b.statut === "attente" ? 0 : 1) || b.le.localeCompare(a.le));

  function decide(change: BatchChange, decision: "valider" | "refuser"): void {
    let motif: string | undefined;
    if (decision === "refuser") {
      const answer = window.prompt("Motif du refus (facultatif) :", "");
      if (answer === null) return;
      motif = answer;
    }
    setBusy(change.id);
    startTransition(async () => {
      const result = await decideLineChangeAction({ id: batchId, changeId: change.id, decision, motif });
      setBusy(null);
      if (!result.success) onDone("error", result.error);
      else onDone("success", decision === "valider" ? (result.data.released ? `Modification appliquée. ${result.data.released} demande(s) de paiement libérée(s).` : "Modification appliquée à l'envoi.") : "Demande refusée.");
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Modifications demandées sur cet envoi</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3">
          {sorted.map((change) => (
            <li key={change.id} className="flex flex-wrap items-start gap-3 rounded-md border p-3 text-sm">
              <Badge variant={change.statut === "attente" ? "accent" : "muted"}>{change.statut === "attente" ? "En attente" : change.statut === "valide" ? "Appliquée" : "Refusée"}</Badge>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {change.op === "ajouter" ? "Ajouter" : "Retirer"} {change.nom} {change.prenom} · {formatDA(change.montant)}
                </p>
                <p className="font-mono text-xs text-muted-foreground">{formatRib(change.rib)}</p>
                <p className="text-muted-foreground">
                  Motif : {change.motif} · demandé par {change.parNom || "?"}
                  {change.statut !== "attente" && change.decideParNom ? ` · ${change.statut === "valide" ? "validé" : "refusé"} par ${change.decideParNom}` : ""}
                  {change.motifRefus ? ` (${change.motifRefus})` : ""}
                </p>
              </div>
              {change.statut === "attente" && isAdmin ? (
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="success" disabled={pending || locked} title={locked ? "Remettez l'envoi en attente pour appliquer cette demande" : undefined} onClick={() => decide(change, "valider")}>
                    <Check />
                    {busy === change.id ? "…" : "Valider"}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => decide(change, "refuser")}>
                    <X />
                    Refuser
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
