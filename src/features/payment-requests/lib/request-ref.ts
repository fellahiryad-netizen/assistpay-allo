/** Référence d'une demande : « 0815/2026AS ». Le numéro repart à 0001 chaque 1er janvier. */
export function requestRef(num: number, year: number): string {
  return `${String(num).padStart(4, "0")}/${year}AS`;
}

/** Identifiant interne : « dp-0815 » jusqu'en 2026, « dp-2027-0001 » ensuite (le n° repart de 1 chaque année). */
export function requestLegacyId(num: number, year: number): string {
  return year <= 2026 ? `dp-${String(num).padStart(4, "0")}` : `dp-${year}-${String(num).padStart(4, "0")}`;
}

/** Année inscrite dans une référence (« 0815/2026AS » → 2026), null si absente. */
export function refYear(ref: string): number | null {
  const match = /\/(\d{4})AS\s*$/i.exec(ref);
  return match?.[1] ? Number(match[1]) : null;
}
