/** Demande de paiement liée à une facture : sa référence et sa date (AAAA-MM-JJ). */
export interface RequestDate {
  ref: string;
  date: string | null;
}

/**
 * Contrôle « la date de règlement ne peut pas précéder la date de la demande de paiement ».
 * Renvoie le message d'erreur (en français) si la date de règlement est antérieure à la demande, sinon `null`.
 * Une date vide ou une demande sans date ne bloque pas.
 */
export function paymentBeforeRequest(paymentDate: string | null, requests: readonly RequestDate[]): string | null {
  if (!paymentDate || !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) return null;
  const late = requests.filter((request) => request.date && /^\d{4}-\d{2}-\d{2}$/.test(request.date) && paymentDate < request.date);
  if (late.length === 0) return null;
  const show = (iso: string): string => iso.split("-").reverse().join("/");
  const first = [...late].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];
  return `La date de règlement (${show(paymentDate)}) est antérieure à la demande de paiement ${first?.ref ?? ""} (${show(first?.date ?? "")}). Un règlement ne peut pas précéder sa demande.`;
}
