import { enRetard, fullName, type FpRequest, type FpStatut } from "@/features/provider-invoices/services/fp-engine";

/** Étapes du circuit d'une facture prestataire, dans l'ordre. */
export const FP_ETAPES: readonly FpStatut[] = ["A_ETABLIR", "ENVOYEE", "A_PAYER", "PAYEE"];

/** Tri proposé pour la liste. */
export type FpSort = "recent" | "ancien" | "montant" | "prestataire";

/** Total d'une étape : nombre de factures et montant connu. */
export interface StageTotal {
  statut: FpStatut;
  count: number;
  amount: number;
}

/** Position (0 à 3) d'une facture dans le circuit ; -1 pour une facture annulée. */
export function stageIndex(statut: FpStatut): number {
  return FP_ETAPES.indexOf(statut);
}

/** Nombre et montant par étape du circuit (les annulées sont ignorées). */
export function stageTotals(requests: readonly FpRequest[]): StageTotal[] {
  return FP_ETAPES.map((statut) => {
    const list = requests.filter((request) => request.st === statut);
    return { statut, count: list.length, amount: Math.round(list.reduce((sum, request) => sum + (request.mt ?? 0), 0) * 100) / 100 };
  });
}

/** Numéro du portail en nombre (FACT00723/2026 → 723) pour trier du plus récent au plus ancien. */
function numberOf(num: string): number {
  const match = /(\d+)/.exec(num);
  return match ? Number(match[1]) : 0;
}

/** Trie les factures (sans modifier la liste d'origine). */
export function sortRequests(requests: readonly FpRequest[], sort: FpSort): FpRequest[] {
  const byRecent = (a: FpRequest, b: FpRequest): number => b.date.localeCompare(a.date) || numberOf(b.num) - numberOf(a.num);
  const copy = [...requests];
  if (sort === "ancien") return copy.sort((a, b) => -byRecent(a, b));
  if (sort === "montant") return copy.sort((a, b) => (b.mt ?? 0) - (a.mt ?? 0) || byRecent(a, b));
  if (sort === "prestataire") return copy.sort((a, b) => fullName(a).localeCompare(fullName(b), "fr") || byRecent(a, b));
  return copy.sort(byRecent);
}

/** Groupe de factures d'un même prestataire. */
export interface ProviderGroup {
  name: string;
  requests: FpRequest[];
  amount: number;
  late: number;
  open: number;
}

/** Regroupe par prestataire ; les groupes avec des retards ou des factures ouvertes passent en premier. */
export function groupByProvider(requests: readonly FpRequest[], today: string): ProviderGroup[] {
  const map = new Map<string, FpRequest[]>();
  for (const request of requests) {
    const key = fullName(request);
    map.set(key, [...(map.get(key) ?? []), request]);
  }
  const groups = [...map.entries()].map(([name, list]) => ({
    name,
    requests: list,
    amount: Math.round(list.reduce((sum, request) => sum + (request.mt ?? 0), 0) * 100) / 100,
    late: list.filter((request) => enRetard(request, today)).length,
    open: list.filter((request) => request.st !== "PAYEE" && request.st !== "ANNULEE").length,
  }));
  return groups.sort((a, b) => b.late - a.late || b.open - a.open || a.name.localeCompare(b.name, "fr"));
}
