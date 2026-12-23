import { db } from "@/lib/db";
import { toIsoDate } from "@/utils/dates";
import { paymentBeforeRequest } from "@/features/payment-requests/lib/payment-date-rule";

/** Client de base de données ou transaction. */
type Reader = Pick<typeof db, "paymentRequest">;

/**
 * Vérifie qu'une date de règlement n'est pas antérieure à la date des demandes de paiement liées à la facture.
 * Renvoie le message d'erreur ou `null` si tout est cohérent (ou si la facture n'a pas de demande).
 */
export async function checkPaymentDate(paymentRefs: readonly string[], paymentDate: string | null, reader: Reader = db): Promise<string | null> {
  if (paymentRefs.length === 0 || !paymentDate) return null;
  const requests = await reader.paymentRequest.findMany({ where: { ref: { in: [...paymentRefs] } }, select: { ref: true, date: true } });
  return paymentBeforeRequest(paymentDate, requests.map((request) => ({ ref: request.ref, date: toIsoDate(request.date) })));
}
