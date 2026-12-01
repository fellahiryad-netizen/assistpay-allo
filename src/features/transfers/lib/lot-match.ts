import { sameBeneficiary } from "@/utils/text";

/** Lot de virements (état envoyé à la banque) réduit à ce qu'il faut pour retrouver le paiement d'un prestataire. */
export interface LotLite {
  id: string;
  ref: string;
  status: string;
  /** Lignes brutes du lot : [n°, banque, agence, compte, clé, nom, suite du nom, ville, montant, sens, …]. */
  lines: unknown;
}

/** Une ligne de crédit (virement vers un prestataire) d'un lot. */
export interface LotLine {
  lotId: string;
  ref: string;
  name: string;
  amount: number;
}

/** Lignes « crédit » d'un lot validé (la ligne « débit » est le compte d'Allo Assistance). */
export function creditLines(lots: readonly LotLite[]): LotLine[] {
  const out: LotLine[] = [];
  for (const lot of lots) {
    if (lot.status !== "valide" || !Array.isArray(lot.lines)) continue;
    for (const raw of lot.lines as unknown[]) {
      if (!Array.isArray(raw) || raw[9] !== "C") continue;
      const amount = Number(raw[8]);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      out.push({ lotId: lot.id, ref: lot.ref, name: `${String(raw[5] ?? "")} ${String(raw[6] ?? "")}`.trim(), amount });
    }
  }
  return out;
}

/**
 * Lots qui ont payé `montant` à `tiers` : un virement du montant exact, sinon un paiement fractionné
 * (plafond par virement) en n parts égales. Renvoie les lots dans l'ordre, sans doublon ; vide si rien ne colle.
 */
export function lotsForPayment(tiers: string, montant: number, lines: readonly LotLine[]): LotLine[] {
  const mine = lines.filter((line) => sameBeneficiary(line.name, tiers));
  const exact = mine.filter((line) => Math.abs(line.amount - montant) < 0.01);
  if (exact.length > 0) return exact.slice(0, 1);
  const amounts = [...new Set(mine.map((line) => line.amount))];
  for (const amount of amounts) {
    const parts = Math.round(montant / amount);
    if (parts < 2 || parts > 12 || Math.abs(parts * amount - montant) >= 1) continue;
    const same = mine.filter((line) => line.amount === amount);
    if (same.length >= parts) return same.slice(0, parts);
  }
  return [];
}

/** Libellé des lots d'un paiement (« VRMNT PRST BDG 1 + 2 … »), sans doublon. */
export function lotLabel(lots: readonly LotLine[]): string {
  return [...new Set(lots.map((lot) => lot.ref))].join(" + ");
}
