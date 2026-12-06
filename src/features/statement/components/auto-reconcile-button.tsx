"use client";

import { useState, useTransition } from "react";
import { Wand2 } from "lucide-react";
import { autoReconcileAction } from "@/app/actions/statement-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";

/** Bouton « Rapprocher automatiquement » : traite d'un clic tous les cas sûrs et indique ce qui reste à examiner. */
export function AutoReconcileButton({ count }: Readonly<{ count: number }>): React.JSX.Element {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  function run(): void {
    startTransition(async () => {
      const result = await autoReconcileAction();
      if (!result.success) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      const { transfers, doubles, remainingTransfers, remainingDoubles, failed } = result.data;
      const done = transfers + doubles;
      const left = remainingTransfers + remainingDoubles;
      setMessage({
        tone: failed > 0 ? "error" : "success",
        text: `${done} cas rapproché(s) automatiquement (${transfers} débit(s) du relevé, ${doubles} virement(s) global(aux)).${failed ? ` ${failed} n'ont pas pu être enregistrés.` : ""} ${left ? `${left} cas restent à examiner ci-dessous, avec la raison indiquée.` : "Plus rien à examiner."}`,
      });
    });
  }

  return (
    <div className="mb-6 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={pending || count === 0} onClick={run}>
          <Wand2 />
          {pending ? "Rapprochement en cours…" : "Rapprocher automatiquement"}
        </Button>
        <span className="text-sm text-muted-foreground">{count} cas à traiter. Seuls les cas sûrs sont rapprochés : l&apos;envoi est reconnu et chaque prestataire est retrouvé au montant exact.</span>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </div>
  );
}
