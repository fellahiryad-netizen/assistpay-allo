/** Facture en attente proposée au rapprochement d'un virement global. */
export interface SuggestCandidate {
  id: string;
  montant: number;
  dateFacture: string | null;
}

/** Une combinaison de factures dont le total égale (ou approche) le montant du virement. */
export interface RemiseSuggestion {
  ids: string[];
  /** Total des factures de la combinaison, en DA. */
  total: number;
  /** Montant du virement moins le total (0 = compte exact ; l'écart est celui de la banque, au centime). */
  gap: number;
  /** Vrai si le total égale le montant à 2 centimes près. */
  exact: boolean;
}

/** Nombre maximal de factures examinées (les plus anciennes) : au-delà, la recherche devient trop longue. */
export const SUGGEST_MAX_CANDIDATES = 34;
const MAX_SOLUTIONS = 400;
const EXACT_TOLERANCE_CENTS = 2;
const APPROX_TOLERANCE_CENTS = 500;

const cents = (value: number): number => Math.round(value * 100);

function half(values: readonly number[]): { sums: Float64Array; masks: Uint32Array } {
  const size = 1 << values.length;
  const sums = new Float64Array(size);
  const masks = new Uint32Array(size);
  for (let mask = 1; mask < size; mask += 1) {
    const low = mask & -mask;
    const bit = 31 - Math.clz32(low);
    sums[mask] = (sums[mask ^ low] ?? 0) + (values[bit] ?? 0);
    masks[mask] = mask;
  }
  return { sums, masks };
}

function search(values: readonly number[], target: number, tolerance: number): Array<{ a: number; b: number }> {
  const mid = Math.floor(values.length / 2);
  const left = half(values.slice(0, mid));
  const right = half(values.slice(mid));
  const order = Array.from({ length: right.sums.length }, (_, index) => index).sort((x, y) => (right.sums[x] ?? 0) - (right.sums[y] ?? 0));
  const sorted = Float64Array.from(order, (index) => right.sums[index] ?? 0);
  const found: Array<{ a: number; b: number }> = [];
  for (let a = 0; a < left.sums.length && found.length < MAX_SOLUTIONS; a += 1) {
    const need = target - (left.sums[a] ?? 0);
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if ((sorted[m] ?? 0) < need - tolerance) lo = m + 1;
      else hi = m;
    }
    for (let k = lo; k < sorted.length && (sorted[k] ?? 0) <= need + tolerance && found.length < MAX_SOLUTIONS; k += 1) {
      const b = order[k] ?? 0;
      if (a === 0 && b === 0) continue;
      found.push({ a, b });
    }
  }
  return found;
}

/**
 * Cherche les combinaisons de factures en attente dont le total est le montant du virement global : « rapprochement intelligent »
 * avant l'encaissement. On regarde d'abord le compte exact (2 centimes), puis, à défaut, les combinaisons à 5 DA près (à vérifier).
 * Les combinaisons qui regroupent les plus anciennes factures passent en premier. Au plus trois sont renvoyées.
 */
export function suggestInvoiceSets(global: number, candidates: readonly SuggestCandidate[], limit = 3): RemiseSuggestion[] {
  const target = cents(global);
  if (!(target > 0)) return [];
  const usable = candidates
    .filter((item) => cents(item.montant) > 0 && cents(item.montant) <= target + APPROX_TOLERANCE_CENTS)
    .sort((x, y) => (x.dateFacture ?? "").localeCompare(y.dateFacture ?? "") || x.id.localeCompare(y.id))
    .slice(0, SUGGEST_MAX_CANDIDATES);
  if (usable.length === 0) return [];
  const values = usable.map((item) => cents(item.montant));
  for (const [tolerance, exact] of [[EXACT_TOLERANCE_CENTS, true], [APPROX_TOLERANCE_CENTS, false]] as const) {
    const mid = Math.floor(values.length / 2);
    const seen = new Set<string>();
    const results: RemiseSuggestion[] = [];
    for (const hit of search(values, target, tolerance)) {
      const picked: number[] = [];
      for (let bit = 0; bit < mid; bit += 1) if (hit.a & (1 << bit)) picked.push(bit);
      for (let bit = 0; bit < values.length - mid; bit += 1) if (hit.b & (1 << bit)) picked.push(mid + bit);
      const key = picked.join(",");
      if (picked.length === 0 || seen.has(key)) continue;
      seen.add(key);
      const total = picked.reduce((sum, index) => sum + (values[index] ?? 0), 0);
      results.push({ ids: picked.map((index) => usable[index]?.id ?? ""), total: total / 100, gap: (target - total) / 100, exact });
    }
    if (results.length === 0) continue;
    const rank = new Map(usable.map((item, index) => [item.id, index]));
    const score = (item: RemiseSuggestion): number => item.ids.reduce((sum, id) => sum + (rank.get(id) ?? 0), 0) / item.ids.length;
    return results.sort((x, y) => (exact ? score(x) - score(y) || Math.abs(x.gap) - Math.abs(y.gap) : Math.abs(x.gap) - Math.abs(y.gap) || score(x) - score(y)) || y.ids.length - x.ids.length).slice(0, limit);
  }
  return [];
}

/** Lit des montants collés (« 11 101 511,79 », un par ligne ou séparés par des « ; ») : espaces, point ou virgule décimale acceptés. */
export function parseAmounts(text: string): number[] {
  return text
    .split(/[\n;]+/)
    .map((part) => part.replace(/[\s\u00a0\u202f]/g, "").replace(/DA|DZD/gi, "").replace(",", "."))
    .filter((part) => /^\d+(\.\d{1,2})?$/.test(part))
    .map(Number)
    .filter((value) => value > 0);
}

/** Rapprochement d'un virement du détail fourni par le payeur : le montant et les factures qu'il règle. */
export interface TransferMatch {
  montant: number;
  ids: string[];
  /** Vrai si le total des factures égale le montant à 2 centimes près ; faux si rien n'a été trouvé (ids vide). */
  found: boolean;
}

/**
 * Rapproche chaque virement du détail du payeur d'une facture (ou d'un petit groupe de factures) en attente : d'abord les factures seules
 * au montant identique (la plus ancienne si plusieurs), puis, pour les montants restants, les groupes de factures qui font le total.
 * Une facture n'est utilisée qu'une fois. Les montants sans correspondance sont renvoyés avec found = false.
 */
export function matchTransferLines(amounts: readonly number[], candidates: readonly SuggestCandidate[]): TransferMatch[] {
  const free = [...candidates].sort((x, y) => (x.dateFacture ?? "").localeCompare(y.dateFacture ?? "") || x.id.localeCompare(y.id));
  const result: TransferMatch[] = amounts.map((montant) => ({ montant, ids: [], found: false }));
  for (const match of result) {
    const index = free.findIndex((item) => Math.abs(cents(item.montant) - cents(match.montant)) <= EXACT_TOLERANCE_CENTS);
    if (index >= 0) {
      match.ids = [free[index]?.id ?? ""];
      match.found = true;
      free.splice(index, 1);
    }
  }
  for (const match of [...result].filter((entry) => !entry.found).sort((x, y) => y.montant - x.montant)) {
    const group = suggestInvoiceSets(match.montant, free, 1)[0];
    if (!group?.exact) continue;
    match.ids = group.ids;
    match.found = true;
    for (const id of group.ids) free.splice(free.findIndex((item) => item.id === id), 1);
  }
  return result;
}

/**
 * Devine le client qui paie à partir des montants du détail : celui dont le plus de factures en attente ont exactement l'un de ces montants.
 * Renvoie null si aucune facture ne correspond.
 */
export function guessClient(amounts: readonly number[], candidates: ReadonlyArray<{ tiers: string; montant: number }>): string | null {
  const wanted = new Set(amounts.map(cents));
  const hits = new Map<string, number>();
  for (const item of candidates) if (wanted.has(cents(item.montant))) hits.set(item.tiers, (hits.get(item.tiers) ?? 0) + 1);
  let best: string | null = null;
  let top = 0;
  for (const [tiers, count] of hits) {
    if (count > top) {
      best = tiers;
      top = count;
    }
  }
  return best;
}
