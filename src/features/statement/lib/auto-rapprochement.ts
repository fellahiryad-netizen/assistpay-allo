import type { DoubleEntryCase, TransferReconciliation } from "@/features/statement/types/double-entry";

const TOLERANCE = 1;

/**
 * Un débit global du relevé peut être rapproché sans intervention quand l'envoi de virements est reconnu,
 * que chaque prestataire de l'envoi a retrouvé sa ou ses factures au Débit, que le total retrouvé égale l'envoi
 * et qu'aucune ligne globale du même montant n'est déjà saisie (sinon c'est un vrai double emploi à examiner).
 */
export function canAutoTransfer(item: TransferReconciliation): boolean {
  if (item.beneficiaries.length === 0 || item.existing.length > 0) return false;
  if (item.beneficiaries.some((beneficiary) => beneficiary.invoices.length === 0)) return false;
  const found = item.beneficiaries.reduce((sum, beneficiary) => sum + beneficiary.invoices.reduce((inner, invoice) => inner + invoice.montant, 0), 0);
  return Math.abs(found - item.montant) <= TOLERANCE;
}

/**
 * Un virement global saisi au Débit se rattache seul à ses lignes par prestataire quand son montant correspond à un envoi
 * enregistré dans l'onglet Virements et que les lignes retrouvées grâce à cet envoi totalisent exactement le global.
 */
export function canAutoDouble(item: DoubleEntryCase): boolean {
  if (item.kind !== "global" || !item.transferRef || item.preselected.length === 0) return false;
  const chosen = new Set(item.preselected);
  const sum = item.candidates.filter((row) => chosen.has(row.id)).reduce((total, row) => total + (row.part ?? row.montant), 0);
  return Math.abs(sum - item.global.montant) <= TOLERANCE;
}

/** Phrase expliquant, pour un cas à examiner, ce qui empêche le rapprochement automatique. */
export function explainTransfer(item: TransferReconciliation): string {
  if (item.existing.length > 0) return "Une ligne du même montant est déjà saisie au Débit : vérifier s'il s'agit du même paiement.";
  const missing = item.beneficiaries.filter((beneficiary) => beneficiary.invoices.length === 0);
  if (missing.length === 0) return "Le total des factures retrouvées ne correspond pas exactement à l'envoi.";
  const names = missing.slice(0, 4).map((beneficiary) => beneficiary.nom).join(", ");
  return `${missing.length} prestataire(s) de l'envoi sans facture au même montant : ${names}${missing.length > 4 ? "…" : ""}.`;
}
