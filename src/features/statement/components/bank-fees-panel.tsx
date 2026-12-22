import Link from "next/link";
import { Card } from "@/components/ui/card";
import type { BankFeeDTO } from "@/features/statement/types";
import { formatDA, formatDate } from "@/utils/format";

/** Totaux et liste des frais bancaires d'une année. */
export interface BankFeesPanelProps {
  year: number;
  years: number[];
  items: BankFeeDTO[];
  summary: { count: number; total: number; months: Array<{ month: string; count: number; total: number }> };
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function monthLabel(key: string): string {
  const [year, month] = key.split("-");
  return `${MONTHS[Number(month) - 1] ?? key} ${year}`;
}

/** Rubrique « Frais bancaires » : total de l'année, total par mois et détail de chaque frais. */
export function BankFeesPanel({ year, years, items, summary }: Readonly<BankFeesPanelProps>): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Année :</span>
        {(years.includes(year) ? years : [year, ...years]).map((value) => (
          <Link key={value} href={`/releve?onglet=frais&annee=${value}`} className={value === year ? "font-semibold underline" : "text-muted-foreground hover:underline"}>
            {value}
          </Link>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Total des frais bancaires {year}</p>
          <p className="text-2xl font-semibold tabular-nums">{formatDA(summary.total)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Nombre de frais</p>
          <p className="text-2xl font-semibold tabular-nums">{summary.count}</p>
        </Card>
      </div>
      <p className="text-sm text-muted-foreground">Chaque relevé importé ajoute ses frais (commissions, TVA, Swift, tenue de compte, agios) ; les totaux se recalculent à partir du détail ci-dessous.</p>
      {items.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun frais bancaire enregistré pour {year}. Ils apparaissent à l'import d'un relevé.</p>
      ) : (
        summary.months.map((group) => (
          <section key={group.month} className="rounded-lg border bg-card">
            <header className="flex items-center justify-between border-b px-3 py-2">
              <h3 className="text-sm font-semibold capitalize">{monthLabel(group.month)}</h3>
              <p className="text-sm font-semibold tabular-nums">
                {formatDA(group.total)} <span className="font-normal text-muted-foreground">({group.count} frais)</span>
              </p>
            </header>
            <ul className="divide-y">
              {items
                .filter((item) => item.date.startsWith(group.month))
                .map((item) => (
                  <li key={item.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                    <span className="w-24 shrink-0 tabular-nums">{formatDate(item.date)}</span>
                    <span className="min-w-0 flex-1 break-words">{item.libelle || "—"}</span>
                    <span className="shrink-0 tabular-nums">{formatDA(item.montant)}</span>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
