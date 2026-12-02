import { FP_ETAPES, stageIndex, type StageTotal } from "@/features/provider-invoices/lib/fp-view";
import { FP_STATUTS, type FpStatut } from "@/features/provider-invoices/services/fp-engine";
import { cn } from "@/utils/cn";
import { formatDA } from "@/utils/format";

/** Libellés courts des étapes, pour le circuit. */
const SHORT: Readonly<Record<FpStatut, string>> = { A_ETABLIR: "À établir", ENVOYEE: "Envoyée", A_PAYER: "À payer", PAYEE: "Payée", ANNULEE: "Annulée" };
const COLOR: Readonly<Record<FpStatut, string>> = {
  A_ETABLIR: "border-amber-500 text-amber-700",
  ENVOYEE: "border-sky-500 text-sky-700",
  A_PAYER: "border-emerald-500 text-emerald-700",
  PAYEE: "border-slate-400 text-slate-600",
  ANNULEE: "border-slate-300 text-slate-500",
};

/** Circuit de la facture en quatre pastilles : établie, envoyée, original reçu, payée. */
export function Stepper({ statut }: Readonly<{ statut: FpStatut }>): React.JSX.Element {
  const current = stageIndex(statut);
  if (current < 0) return <span className="text-xs text-muted-foreground">Annulée</span>;
  return (
    <ol className="flex items-center gap-1" aria-label={`Étape : ${FP_STATUTS[statut]}`}>
      {FP_ETAPES.map((etape, index) => (
        <li key={etape} className="flex items-center gap-1" title={SHORT[etape]}>
          <span className={cn("h-2.5 w-2.5 rounded-full border-2", index <= current ? "border-primary bg-primary" : "border-muted-foreground/40 bg-transparent", index === current && "ring-2 ring-primary/30")} />
          {index < FP_ETAPES.length - 1 ? <span className={cn("h-0.5 w-4", index < current ? "bg-primary" : "bg-muted-foreground/30")} /> : null}
        </li>
      ))}
    </ol>
  );
}

/** Tableau de bord du circuit : une carte par étape (nombre et montant), un clic filtre la liste. */
export function StageBoard({ totals, active, late, onPick }: Readonly<{ totals: readonly StageTotal[]; active: FpStatut | "TOUS" | "RETARD"; late: number; onPick: (key: FpStatut | "TOUS" | "RETARD") => void }>): React.JSX.Element {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {totals.map((total, index) => (
        <button key={total.statut} type="button" onClick={() => onPick(active === total.statut ? "TOUS" : total.statut)} aria-pressed={active === total.statut} className={cn("relative rounded-lg border-l-4 border bg-card p-3 text-left transition hover:shadow-md", COLOR[total.statut], active === total.statut && "ring-2 ring-primary")}>
          <span className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide">
            <span>{index + 1}. {SHORT[total.statut]}</span>
          </span>
          <span className="mt-1 block text-2xl font-bold tabular-nums text-foreground">{total.count}</span>
          <span className="block text-xs text-muted-foreground">{total.amount ? formatDA(total.amount) : "montant non saisi"}</span>
        </button>
      ))}
      <button type="button" onClick={() => onPick(active === "RETARD" ? "TOUS" : "RETARD")} aria-pressed={active === "RETARD"} className={cn("rounded-lg border bg-card p-3 text-left transition hover:shadow-md", late ? "border-destructive text-destructive" : "text-muted-foreground", active === "RETARD" && "ring-2 ring-primary")}>
        <span className="text-xs font-semibold uppercase tracking-wide">À relancer</span>
        <span className="mt-1 block text-2xl font-bold tabular-nums">{late}</span>
        <span className="block text-xs">original attendu en retard</span>
      </button>
    </div>
  );
}
