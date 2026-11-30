"use client";

import { useState, useTransition } from "react";
import { Check, CheckCheck, X } from "lucide-react";
import { rejectMatchingAction, validateExactMatchingsAction, validateMatchingAction } from "@/app/actions/transfer-actions";
import { Notice } from "@/components/common/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MatchingDTO } from "@/features/transfers/services/transfer-matching";
import { formatDA, formatDate } from "@/utils/format";

/** Rapprochements envoi ↔ relevé : détecter, valider ou refuser chacun d'eux. */
export function MatchingPanel({ items, canEdit }: Readonly<{ items: MatchingDTO[]; canEdit: boolean }>): React.JSX.Element | null {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (items.length === 0 && !message) return null;
  const exact = items.filter((item) => !item.ambiguous && !item.titled).length;

  function one(item: MatchingDTO, kind: "valider" | "refuser"): void {
    startTransition(async () => {
      const input = { batchId: item.batchId, lineId: item.lineId };
      const outcome = kind === "valider" ? await validateMatchingAction(input) : await rejectMatchingAction(input);
      setMessage(outcome.success ? { tone: "success", text: kind === "valider" ? `Envoi ${item.ref} validé, titre du relevé corrigé.` : "Rapprochement refusé." } : { tone: "error", text: outcome.error });
    });
  }

  function all(): void {
    startTransition(async () => {
      const outcome = await validateExactMatchingsAction();
      setMessage(
        outcome.success
          ? { tone: "success", text: `${outcome.data.validated} rapprochement(s) validé(s)${outcome.data.skipped ? `, ${outcome.data.skipped} à examiner à la main` : ""}.` }
          : { tone: "error", text: outcome.error },
      );
    });
  }

  return (
    <section className="mb-4 rounded-lg border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Rapprochements avec le relevé ({items.length})</h2>
          <p className="text-xs text-muted-foreground">Un débit du relevé a le même montant qu&apos;un envoi encore en attente. En validant, l&apos;envoi est validé et le titre de la banque est remplacé par celui de l&apos;envoi.</p>
        </div>
        {canEdit && exact > 1 ? (
          <Button size="sm" disabled={pending} onClick={all}>
            <CheckCheck />
            Valider les {exact} sans ambiguïté
          </Button>
        ) : null}
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <ul className="mt-2 flex flex-col gap-2">
        {items.map((item) => (
          <li key={`${item.batchId}-${item.lineId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
            <div className="min-w-0">
              <p className="font-medium">
                {item.ref} <span className="font-normal text-muted-foreground">· {item.produit} · {item.mois} {item.annee ?? ""} · {item.nb} virements</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Relevé du {formatDate(item.date)} · {formatDA(item.montant)} · « {item.libelle} »
              </p>
              <p className="text-xs">
                Titre après validation : <strong>{item.ref}</strong>
              </p>
              {item.ambiguous ? <Badge variant="warning">Plusieurs possibilités : vérifiez avant de valider</Badge> : null}
            </div>
            {canEdit ? (
              <div className="flex gap-1">
                <Button size="sm" disabled={pending} onClick={() => one(item, "valider")}>
                  <Check />
                  Valider
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => one(item, "refuser")}>
                  <X />
                  Ce n&apos;est pas ce virement
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
