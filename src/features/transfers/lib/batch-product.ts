import { sameBeneficiary } from "@/utils/text";

/** Demande de paiement de remboursement, réduite à ce qui sert à la reconnaître dans un lot. */
export interface RefundRequestLite {
  beneficiaire: string;
  montant: number;
}

/**
 * Libellé du type d'un lot de virements. Un lot « Autre » dont tous les virements sont des remboursements
 * s'appelle « Remboursement » ; s'il en mélange avec d'autres dépenses : « Autre (dont remboursements) ».
 */
export function batchProductLabel(type: string, lines: unknown, refunds: readonly RefundRequestLite[], fallback: string): string {
  if (type !== "C" || !Array.isArray(lines)) return fallback;
  const credits = (lines as unknown[]).filter((raw): raw is unknown[] => Array.isArray(raw) && raw[9] === "C");
  if (credits.length === 0) return fallback;
  const matched = credits.filter((raw) => {
    const name = `${String(raw[5] ?? "")} ${String(raw[6] ?? "")}`.trim();
    const amount = Number(raw[8]);
    return refunds.some((refund) => Math.abs(refund.montant - amount) < 0.01 && sameBeneficiary(refund.beneficiaire, name));
  }).length;
  if (matched === 0) return fallback;
  return matched === credits.length ? "Remboursement" : "Autre (dont remboursements)";
}
