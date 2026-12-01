/** Repère indicatif de l'offre gratuite Supabase (500 Mo) : sert seulement à situer la taille de la base. */
export const DB_REFERENCE_BYTES = 500 * 1024 * 1024;

/** Taille lisible en français : « 12,4 Mo ». */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["o", "Ko", "Mo", "Go"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

/** Nombre d'actions pour un jour. */
export interface DayCount {
  day: string;
  count: number;
}

/**
 * Série continue des `days` derniers jours jusqu'à `today` (AAAA-MM-JJ) : les jours sans action valent 0.
 * `rows` peut être incomplet et dans n'importe quel ordre.
 */
export function dailySeries(rows: readonly DayCount[], today: string, days: number): DayCount[] {
  const known = new Map(rows.map((row) => [row.day, row.count]));
  const end = new Date(`${today}T12:00:00Z`);
  const out: DayCount[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const day = new Date(end.getTime() - back * 86_400_000).toISOString().slice(0, 10);
    out.push({ day, count: known.get(day) ?? 0 });
  }
  return out;
}

/** Part en pourcentage (0 à 100, arrondie), bornée. */
export function percentOf(value: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((value / total) * 100)));
}
