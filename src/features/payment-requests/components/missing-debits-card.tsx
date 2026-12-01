"use client";

import { useState, useTransition } from "react";
import { FilePlus2 } from "lucide-react";
import { createMissingDebitsAction } from "@/app/actions/dp-debit-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import type { MissingDebit } from "@/features/payment-requests/services/dp-debit-service";
import { formatDA, formatDate } from "@/utils/format";

/** Demandes de paiement sans débit dans « Factures fournisseurs » : création en un clic (administrateur). */
export function MissingDebitsCard({ items }: Readonly<{ items: MissingDebit[] }>): React.JSX.Element | null {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (items.length === 0 && !message) return null;
  const toCreate = items.filter((item) => item.action === "creer").length;
  const toLink = items.length - toCreate;

  function run(): void {
    startTransition(async () => {
      const result = await createMissingDebitsAction();
      setMessage(
        result.success
          ? { tone: result.data.failed ? "error" : "success", text: `${result.data.created} débit(s) créé(s), ${result.data.linked} relié(s) à une facture existante${result.data.failed ? `, ${result.data.failed} en échec` : ""}.` }
          : { tone: "error", text: result.error },
      );
    });
  }

  return (
    <section className="mb-4 rounded-lg border border-warning/50 bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Demandes de paiement sans débit fournisseur ({items.length})</h2>
          <p className="text-xs text-muted-foreground">
            Chaque demande doit laisser une trace dans Factures fournisseurs, avec le lot de virement et la date. {toCreate} débit(s) à créer, {toLink} à relier à une facture identique déjà saisie.
          </p>
        </div>
        {items.length > 0 ? (
          <Button size="sm" disabled={pending} onClick={run}>
            <FilePlus2 />
            Créer les débits ({items.length})
          </Button>
        ) : null}
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {items.length > 0 ? (
        <ul className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto">
          {items.slice(0, 60).map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-xs">
              <span className="font-medium">
                {item.ref} · {item.beneficiaire} · {formatDA(item.montant)}
              </span>
              <span className="text-muted-foreground">
                {item.action === "relier" ? "relier · " : ""}
                {item.lots ? `${item.lots}${item.dateVirement ? ` · viré le ${formatDate(item.dateVirement)}` : ""}` : "virement non retrouvé"}
              </span>
            </li>
          ))}
          {items.length > 60 ? <li className="text-xs text-muted-foreground">… et {items.length - 60} autre(s).</li> : null}
        </ul>
      ) : null}
    </section>
  );
}
