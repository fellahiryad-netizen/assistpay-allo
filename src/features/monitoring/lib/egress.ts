/** Relevés du compteur « lignes lues par la base », un par jour (AAAA-MM-JJ → total cumulé depuis la dernière remise à zéro des statistiques). */
export type EgressSnapshots = Record<string, number>;

/** Lignes lues pour un jour. */
export interface EgressDay {
  day: string;
  rows: number;
}

/** Nombre de jours de relevés gardés. */
export const EGRESS_KEEP_DAYS = 40;

/** Lit les relevés enregistrés (lecture tolérante : tout ce qui n'est pas un jour avec un nombre positif est ignoré). */
export function readSnapshots(value: unknown): EgressSnapshots {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).snaps : null;
  const out: EgressSnapshots = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [day, rows] of Object.entries(raw)) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof rows === "number" && Number.isFinite(rows) && rows >= 0) out[day] = rows;
  }
  return out;
}

/** Ajoute (ou remplace) le relevé du jour et ne garde que les `EGRESS_KEEP_DAYS` derniers jours. */
export function withSnapshot(snaps: EgressSnapshots, today: string, total: number): EgressSnapshots {
  const days = Object.keys({ ...snaps, [today]: total }).sort().slice(-EGRESS_KEEP_DAYS);
  const merged = { ...snaps, [today]: total };
  return Object.fromEntries(days.map((day) => [day, merged[day] ?? 0]));
}

/**
 * Lignes lues par jour sur les `days` derniers jours jusqu'à `today` : écart entre un relevé et le précédent.
 * Si le compteur a été remis à zéro entre deux relevés (écart négatif), le relevé lui-même est pris. Un jour sans relevé vaut 0 ;
 * quand plusieurs jours se sont écoulés sans relevé, tout l'écart est mis sur le jour du relevé suivant.
 */
export function dailyRows(snaps: EgressSnapshots, today: string, days: number): EgressDay[] {
  const keys = Object.keys(snaps).sort();
  const delta = new Map<string, number>();
  keys.forEach((day, index) => {
    const previous = index > 0 ? snaps[keys[index - 1] ?? ""] ?? 0 : null;
    const current = snaps[day] ?? 0;
    if (previous === null) return;
    delta.set(day, current >= previous ? current - previous : current);
  });
  const end = new Date(`${today}T12:00:00Z`);
  const out: EgressDay[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const day = new Date(end.getTime() - back * 86_400_000).toISOString().slice(0, 10);
    out.push({ day, rows: delta.get(day) ?? 0 });
  }
  return out;
}

/** Volume estimé en octets : lignes lues × taille moyenne d'une ligne stockée. */
export function estimateBytes(rows: number, avgRowBytes: number): number {
  return Number.isFinite(rows) && Number.isFinite(avgRowBytes) && rows > 0 && avgRowBytes > 0 ? Math.round(rows * avgRowBytes) : 0;
}
