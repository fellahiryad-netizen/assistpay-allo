/* Recherche intelligente d'un montant : une ligne du relevé ou un montant saisi peut régler des factures entières, des débours,
   des frais de gestion, seuls ou mélangés, d'une ou de plusieurs succursales. Fonctions pures, lecture seule : aucun calcul de facture. */

/** Partie réglable d'une facture (montant en centimes). */
export interface ComboPart {
  /** Identifiant unique de la partie (« idFacture:partie »). */
  key: string;
  invoiceId: string;
  part: "tout" | "debours" | "frais";
  cents: number;
  /** Succursale de la facture (clé majuscule), vide si inconnue. */
  branch: string;
  tiers: string;
  /** AAAA-MM-JJ, vide si inconnue : les plus anciennes sont préférées. */
  date: string;
}

/** Combinaison trouvée. */
export interface ComboResult {
  parts: ComboPart[];
  totalCents: number;
  /** Toutes les parties viennent de la même succursale (ou aucune n'en a). */
  sameBranch: boolean;
  /** Toutes les parties viennent du même tiers. */
  sameTiers: boolean;
  /** Plus c'est haut, plus la combinaison est vraisemblable. */
  score: number;
}

/** Options de recherche. */
export interface ComboOptions {
  /** Écart accepté en centimes (50 = 0,50 DA). */
  tolerance?: number;
  maxSize?: number;
  limit?: number;
  /** Nombre maximal de parties examinées (les plus anciennes d'abord). */
  maxPool?: number;
}

const STEP_LIMIT = 400_000;

function conflicting(list: readonly ComboPart[], next: ComboPart): boolean {
  return list.some((entry) => entry.invoiceId === next.invoiceId && (entry.part === "tout" || next.part === "tout" || entry.part === next.part));
}

/**
 * Combinaisons de 1 à `maxSize` parties dont la somme égale la cible (± tolérance), triées de la plus vraisemblable à la moins :
 * même succursale, même tiers, peu de parties, factures anciennes. Deux parties d'une même facture ne sont permises que débours + frais.
 */
export function findPartCombos(parts: readonly ComboPart[], targetCents: number, options: ComboOptions = {}): ComboResult[] {
  const tolerance = options.tolerance ?? 50;
  const maxSize = options.maxSize ?? 4;
  const limit = options.limit ?? 8;
  const pool = parts
    .filter((part) => part.cents > 0 && part.cents <= targetCents + tolerance)
    .sort((a, b) => (a.date || "9").localeCompare(b.date || "9") || b.cents - a.cents)
    .slice(0, options.maxPool ?? 90)
    .sort((a, b) => b.cents - a.cents);
  const suffix: number[] = new Array(pool.length + 1).fill(0);
  for (let index = pool.length - 1; index >= 0; index -= 1) suffix[index] = (suffix[index + 1] ?? 0) + (pool[index]?.cents ?? 0);
  const found: ComboPart[][] = [];
  const pick: ComboPart[] = [];
  let steps = 0;
  const walk = (start: number, sum: number): void => {
    if (found.length >= limit * 6 || ++steps > STEP_LIMIT) return;
    if (pick.length > 0 && Math.abs(sum - targetCents) <= tolerance) {
      found.push(pick.slice());
      return;
    }
    if (pick.length >= maxSize) return;
    for (let index = start; index < pool.length; index += 1) {
      if (sum + (suffix[index] ?? 0) + tolerance < targetCents) return;
      const option = pool[index];
      if (!option) continue;
      const next = sum + option.cents;
      if (next > targetCents + tolerance || conflicting(pick, option)) continue;
      pick.push(option);
      walk(index + 1, next);
      pick.pop();
    }
  };
  walk(0, 0);
  const results = found.map((list): ComboResult => {
    const branches = new Set(list.map((entry) => entry.branch).filter(Boolean));
    const tiers = new Set(list.map((entry) => entry.tiers.trim().toUpperCase()).filter(Boolean));
    const sameBranch = branches.size <= 1;
    const sameTiers = tiers.size <= 1;
    const whole = list.filter((entry) => entry.part === "tout").length;
    const score = (sameBranch ? 100 : 0) + (sameTiers ? 20 : 0) - list.length * 10 + whole * 2 - Math.abs(list.reduce((sum, entry) => sum + entry.cents, 0) - targetCents) / 100;
    return { parts: list, totalCents: list.reduce((sum, entry) => sum + entry.cents, 0), sameBranch, sameTiers, score };
  });
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Parties les plus proches du montant (écart relatif ≤ `ratio`), pour aider quand rien ne tombe juste. */
export function nearestParts(parts: readonly ComboPart[], targetCents: number, ratio = 0.02, limit = 5): Array<{ part: ComboPart; gapCents: number }> {
  return parts
    .map((part) => ({ part, gapCents: part.cents - targetCents }))
    .filter((entry) => Math.abs(entry.gapCents) <= targetCents * ratio)
    .sort((a, b) => Math.abs(a.gapCents) - Math.abs(b.gapCents))
    .slice(0, limit);
}
