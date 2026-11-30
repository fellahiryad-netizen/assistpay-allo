"use client";

import { useState, useTransition } from "react";
import { CheckCheck } from "lucide-react";
import { applySettlementCorrectionsAction } from "@/app/actions/statement-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import type { SettlementCorrection } from "@/features/statement/services/settlement-correction";
import { formatDA, formatDate } from "@/utils/format";

/** Paiements déjà virés dont les factures du prestataire sont restées « en attente » : à affecter en un clic. */
export function SettlementCorrectionCard({ items, canEdit }: Readonly<{ items: SettlementCorrection[]; canEdit: boolean }>): React.JSX.Element | null {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (items.length === 0 && !message) return null;

  function apply(ids: string[]): void {
    startTransition(async () => {
      const result = await applySettlementCorrectionsAction({ ids });
      setMessage(result.success ? { tone: "success", text: `${result.data.corrected} paiement(s) affecté(s) aux factures en attente.` } : { tone: "error", text: result.error });
    });
  }

  return (
    <section className="mb-4 rounded-lg border border-warning/50 bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Paiements déjà effectués, factures encore « en attente » ({items.length})</h2>
          <p className="text-xs text-muted-foreground">Ces virements sont passés au relevé mais ne sont pas retirés des paiements à venir : ils sont comptés deux fois. Affectez-les aux factures du prestataire (la plus ancienne d&apos;abord).</p>
        </div>
        {canEdit && items.length > 0 ? (
          <Button size="sm" disabled={pending} onClick={() => apply(items.map((item) => item.id))}>
            <CheckCheck />
            Tout corriger ({items.length})
          </Button>
        ) : null}
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <ul className="mt-2 flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
            <div>
              <p className="font-medium">
                {item.tiers} · {formatDA(item.montant)} {item.date ? <span className="font-normal text-muted-foreground">· viré le {formatDate(item.date)}</span> : null}
                {item.envoi ? <span className="font-normal text-muted-foreground"> · {item.envoi}</span> : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {item.targets.map((target) => `${target.numero} : ${formatDA(target.amount)}${target.remainingAfter > 0 ? ` (reste ${formatDA(target.remainingAfter)})` : " (soldée)"}`).join(" ; ")}
                {item.leftover >= 0.5 ? ` ; ${formatDA(item.leftover)} sans facture` : ""}
              </p>
            </div>
            {canEdit ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => apply([item.id])}>
                Affecter
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
