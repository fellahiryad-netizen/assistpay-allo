import { db } from "@/lib/db";
import { jsonList } from "@/lib/json-list";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { alreadySettledMessage, findTwin, twinMessage, type TwinInvoice, type TwinRequest, type TwinSubject } from "@/features/payment-requests/lib/twin-lock";
import { toIsoDate } from "@/utils/dates";

/**
 * Verrou « facture déjà réglée » : pour chaque facture, cherche la même facture (même prestataire, même numéro, même montant)
 * déjà réglée, déjà en attente ou déjà présente dans une demande de paiement.
 * Renvoie le message d'erreur à afficher à la facturation, ou `null` si rien ne bloque.
 */
export async function checkTwins(subjects: readonly TwinSubject[]): Promise<string | null> {
  const targets = subjects.filter((subject) => subject.numero.trim() !== "" && subject.montant > 0);
  if (targets.length === 0) return null;
  const ranges = targets.map((subject) => ({ gte: subject.montant - 0.01, lte: subject.montant + 0.01 }));
  const [invoiceRows, requestRows] = await Promise.all([
    db.invoice.findMany({ where: { sens: "DEBIT", status: { not: "ANNULE" }, OR: ranges.map((montant) => ({ montant })) } }),
    db.paymentRequest.findMany({ where: { OR: ranges.map((montant) => ({ montant })) } }),
  ]);
  const invoices: TwinInvoice[] = invoiceRows.map((row) => ({
    id: row.id,
    legacyId: row.legacyId,
    tiers: row.tiers,
    numero: row.numero,
    montant: decimalToNumber(row.montant) ?? 0,
    status: row.status,
    dateOperation: toIsoDate(row.dateOperation) ?? "",
    paymentRefs: jsonList(row.paymentRefs),
  }));
  const requests: TwinRequest[] = requestRows.map((row) => ({
    ref: row.ref,
    beneficiaire: row.beneficiaire,
    montant: decimalToNumber(row.montant) ?? 0,
    pieces: jsonList(row.pieces),
    invoiceIds: jsonList(row.invoiceIds),
  }));
  for (const subject of targets) {
    const twin = findTwin(subject, invoices, requests);
    if (twin) return twinMessage(subject, twin);
  }
  return null;
}

/** Message quand une facture déjà réglée est mise dans une nouvelle demande de paiement. */
export function settledInvoiceMessage(subject: TwinSubject, dateOperation: string): string {
  return alreadySettledMessage(subject, dateOperation);
}
