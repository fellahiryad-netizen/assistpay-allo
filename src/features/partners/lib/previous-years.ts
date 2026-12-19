/** Première année suivie dans l'historique des partenaires. */
export const FIRST_TRACKED_YEAR = 2024;

/**
 * Années antérieures suivies : de 2024 à l'année qui précède l'année en cours (2024 et 2025 en 2026, puis 2024, 2025 et 2026 en 2027…).
 * `today` : date du jour `AAAA-MM-JJ`.
 */
export function previousYears(today: string): number[] {
  const current = Number(today.slice(0, 4));
  const years: number[] = [];
  for (let year = FIRST_TRACKED_YEAR; year < current; year += 1) years.push(year);
  return years;
}

/** « 2024 et 2025 », « 2024, 2025 et 2026 ». */
export function yearsLabel(years: readonly number[]): string {
  if (years.length <= 1) return years.join("");
  return `${years.slice(0, -1).join(", ")} et ${years[years.length - 1]}`;
}
