import { round2 } from "@/utils/amounts";

/** Frais à enregistrer : ceux du fichier qui ne sont pas déjà en base (comparés par date et montant, en comptant les doublons du même jour). */
export function feesToStore<T extends { date: string; montant: number }>(fees: readonly T[], existing: ReadonlyArray<{ date: string; montant: number }>): T[] {
  const stock = new Map<string, number>();
  const keyOf = (item: { date: string; montant: number }): string => `${item.date}|${round2(item.montant).toFixed(2)}`;
  for (const row of existing) stock.set(keyOf(row), (stock.get(keyOf(row)) ?? 0) + 1);
  const out: T[] = [];
  for (const fee of fees) {
    const key = keyOf(fee);
    const left = stock.get(key) ?? 0;
    if (left > 0) stock.set(key, left - 1);
    else out.push(fee);
  }
  return out;
}

/** Total des frais par mois (le plus récent d'abord), nombre de frais et total général. */
export function summariseFees(items: ReadonlyArray<{ date: string; montant: number }>): { count: number; total: number; months: Array<{ month: string; count: number; total: number }> } {
  const byMonth = new Map<string, { count: number; total: number }>();
  for (const item of items) {
    const month = item.date.slice(0, 7);
    const current = byMonth.get(month) ?? { count: 0, total: 0 };
    byMonth.set(month, { count: current.count + 1, total: round2(current.total + item.montant) });
  }
  return {
    count: items.length,
    total: round2(items.reduce((sum, item) => sum + item.montant, 0)),
    months: [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, value]) => ({ month, ...value })),
  };
}
