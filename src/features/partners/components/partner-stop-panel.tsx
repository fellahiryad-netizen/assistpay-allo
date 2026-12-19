"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PauseCircle, PlayCircle } from "lucide-react";
import { reactivatePartnerAction, stopPartnerAction } from "@/app/actions/partner-status-actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PartnerStop } from "@/features/partners/lib/partner-status";
import { formatDA } from "@/utils/format";

/** Bandeau d'arrêt d'un partenaire : état, reste à solder, et (administrateur) arrêt ou réactivation. */
export function PartnerStopPanel({ partner, stop, balance, pending, oldestDays, isAdmin, today }: Readonly<{ partner: string; stop: PartnerStop | null; balance: number; pending: number; oldestDays: number; isAdmin: boolean; today: string }>): React.JSX.Element | null {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [motif, setMotif] = useState("");
  const [error, setError] = useState<string | null>(null);

  function run(task: () => Promise<{ success: boolean; error?: string }>): void {
    startTransition(async () => {
      setError(null);
      const result = await task();
      if (!result.success) {
        setError(result.error ?? "Opération impossible.");
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  if (!stop && !isAdmin) return null;
  if (!stop) {
    return (
      <div className="mb-4">
        {open ? (
          <Card className="flex flex-col gap-3 p-4">
            <p className="text-sm font-medium">Arrêter {partner} : le partenaire n&apos;apparaît plus pour les nouvelles factures, ni dans les avances automatiques. Les factures et l&apos;historique restent.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex flex-col gap-1 text-xs font-medium">
                Date d&apos;arrêt
                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
                Motif (facultatif)
                <input value={motif} maxLength={200} onChange={(event) => setMotif(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" placeholder="Non-renouvellement, résiliation…" />
              </label>
            </div>
            {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="button" disabled={busy || !date} onClick={() => run(() => stopPartnerAction({ key: partner, date, motif }))}>
                Confirmer l&apos;arrêt
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Annuler
              </Button>
            </div>
          </Card>
        ) : (
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            <PauseCircle />
            Marquer ce partenaire comme arrêté
          </Button>
        )}
      </div>
    );
  }
  const [y, m, d] = stop.date.split("-");
  return (
    <Card className="mb-4 flex flex-col gap-2 border-2 p-4">
      <p className="text-sm font-bold">
        Partenaire arrêté depuis le {d}/{m}/{y}
        {stop.motif ? ` — ${stop.motif}` : ""}
      </p>
      {balance > 0.5 ? (
        <p className="text-sm font-bold">
          Reste à solder : {formatDA(balance)} sur {pending} facture(s){oldestDays ? `, la plus ancienne a ${oldestDays} jours` : ""}. À suivre jusqu&apos;au dernier paiement.
        </p>
      ) : (
        <p className="text-sm">Plus rien à encaisser : tout est soldé.</p>
      )}
      {isAdmin ? (
        <div className="flex flex-col items-start gap-1">
          <Button type="button" variant="outline" disabled={busy} onClick={() => run(() => reactivatePartnerAction({ key: partner }))}>
            <PlayCircle />
            Réactiver le partenaire
          </Button>
          {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
        </div>
      ) : null}
    </Card>
  );
}
