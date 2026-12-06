import { sameBeneficiary } from "@/utils/text";

/** Prestataire d'un envoi de virements : son nom et la part qu'il y reçoit. */
export interface ShareBeneficiary {
  nom: string;
  montant: number;
}

/**
 * Nombre de parts égales (de 1 à 12) qui composent `montant` quand chaque envoi verse `part` ; null si le compte n'est pas rond (± 1 DA).
 * Un paiement est fractionné quand le plafond par virement oblige à le payer en plusieurs envois de même montant.
 */
export function partsCount(montant: number, part: number): number | null {
  if (!(part > 0) || !(montant > 0)) return null;
  const count = Math.round(montant / part);
  if (count < 1 || count > 12) return null;
  return Math.abs(count * part - montant) <= 1 ? count : null;
}

/** Les lots d'une facture (« sept-01-2026 + sept2026 ») en minuscules, sans espaces autour. */
export function lotRefs(lots: string | undefined | null): string[] {
  return (lots ?? "")
    .split("+")
    .map((ref) => ref.trim().toLowerCase())
    .filter(Boolean);
}

/** La facture dit-elle avoir été payée par cet envoi ? */
export function isInLot(lots: string | undefined | null, ref: string): boolean {
  return lotRefs(lots).includes(ref.trim().toLowerCase());
}

/**
 * Montant d'une facture couvert par un envoi : sa part dans cet envoi quand la facture est payée en plusieurs envois égaux
 * (facture de 1 085 900 DA payée 542 950 + 542 950), son montant entier sinon.
 */
export function coveredByBatch(invoice: { tiers: string; montant: number }, beneficiaries: readonly ShareBeneficiary[]): number {
  for (const beneficiary of beneficiaries) {
    if (!sameBeneficiary(invoice.tiers, beneficiary.nom)) continue;
    const count = partsCount(invoice.montant, beneficiary.montant);
    if (count !== null && count >= 2) return beneficiary.montant;
  }
  return invoice.montant;
}
