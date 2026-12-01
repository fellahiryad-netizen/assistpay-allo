import { db } from "@/lib/db";
import type { Invoice } from "@/generated/prisma/client";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { creditLines, lotLabel, lotsForPayment } from "@/features/transfers/lib/lot-match";

function extraOf(value: Invoice["extra"]): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Lot de virements (état groupé envoyé à la banque) qui a payé chaque facture fournisseur réglée de la page.
 * Ordre de recherche : lot écrit sur la facture (création depuis la demande de paiement), lot du rapprochement
 * (`envoi`), puis recherche dans les lots validés par prestataire et montant.
 */
export async function lotsOfInvoices(rows: readonly Invoice[]): Promise<Record<string, string>> {
  const paid = rows.filter((row) => row.sens === "DEBIT" && row.status === "REGLE");
  if (paid.length === 0) return {};
  const batches = await db.transferBatch.findMany({ select: { id: true, legacyId: true, ref: true, status: true, lines: true } });
  const refOf = new Map(batches.flatMap((batch) => [[batch.legacyId, batch.ref] as const, [batch.id, batch.ref] as const]));
  const lines = creditLines(batches);
  const out: Record<string, string> = {};
  for (const row of paid) {
    const extra = extraOf(row.extra);
    const written = extra.virement && typeof extra.virement === "object" ? (extra.virement as { lots?: unknown }).lots : undefined;
    const envoi = typeof extra.envoi === "string" ? refOf.get(extra.envoi) : undefined;
    const stored: string = typeof written === "string" ? written : "";
    const label: string = stored || envoi || lotLabel(lotsForPayment(row.tiers, decimalToNumber(row.montant), lines));
    if (label) out[row.id] = label;
  }
  return out;
}
