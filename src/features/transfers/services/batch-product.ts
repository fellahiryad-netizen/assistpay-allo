import { db } from "@/lib/db";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { mentionsRefund } from "@/features/refunds/lib/refunds";
import type { RefundRequestLite } from "@/features/transfers/lib/batch-product";

/** Demandes de paiement de remboursement (nature « Remboursement » ou « Bon de remboursement », compagnie choisie ou à choisir). */
export async function loadRefundRequests(): Promise<RefundRequestLite[]> {
  const rows = await db.paymentRequest.findMany({ where: { produit: "Autre" }, select: { beneficiaire: true, montant: true, nature: true, extra: true } });
  return rows
    .filter((row) => mentionsRefund(row.nature) || Boolean(row.extra && typeof row.extra === "object" && !Array.isArray(row.extra) && (row.extra as Record<string, unknown>).remboursement))
    .map((row) => ({ beneficiaire: row.beneficiaire, montant: decimalToNumber(row.montant) }));
}
