/** Facture en attente pouvant recevoir un paiement. */
export interface OpenInvoice {
  id: string;
  /** Reste à régler (DA). */
  remaining: number;
  /** Date de la facture (AAAA-MM-JJ) : les plus anciennes sont soldées d'abord. */
  dateFacture: string | null;
}

/** Part d'un virement affectée à une facture. */
export interface Allocation {
  id: string;
  amount: number;
}

/**
 * Répartit le montant d'un virement sur les factures en attente d'un même prestataire, de la plus ancienne à la plus récente.
 * Chaque facture reçoit au plus son reste à régler ; ce qui dépasse est renvoyé dans `leftover`.
 */
export function allocatePayment(invoices: readonly OpenInvoice[], amount: number): { allocations: Allocation[]; leftover: number } {
  const ordered = [...invoices].filter((invoice) => invoice.remaining > 0).sort((a, b) => (a.dateFacture ?? "9999").localeCompare(b.dateFacture ?? "9999") || a.id.localeCompare(b.id));
  let left = Math.round(amount * 100);
  const allocations: Allocation[] = [];
  for (const invoice of ordered) {
    if (left <= 0) break;
    const take = Math.min(left, Math.round(invoice.remaining * 100));
    allocations.push({ id: invoice.id, amount: take / 100 });
    left -= take;
  }
  return { allocations, leftover: Math.max(0, left) / 100 };
}
