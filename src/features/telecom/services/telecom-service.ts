import { db } from "@/lib/db";
import { jsonList } from "@/lib/json-list";
import type { AuthUser } from "@/features/access/types";
import { AT_LINES, lineOf, monthsBetween, monthsFromText, operatorOf, readDpMonths, type TelecomItem } from "@/features/telecom/lib/telecom";
import { fail, ok, type ActionResult } from "@/types";

const WORDS = ["mobilis", "ooredoo", "oredoo", "telecom", "wataniya", "watanya", "nedjma", "djezzy", "orascom"];
/** Type de ligne noté sur la facture elle-même (données complémentaires), pour les anciens paiements dont le libellé ne le dit pas. */
function readExtraLine(extra: unknown): string {
  const value = extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>).ligneTelecom : null;
  return typeof value === "string" ? value : "";
}
/** Mois payés notés sur la facture elle-même (données complémentaires), pour un paiement dont le libellé ne les dit pas. */
function readExtraMonths(extra: unknown): ReturnType<typeof readDpMonths> {
  const raw = extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>).moisTelecom : null;
  return raw ? readDpMonths({ telecom: raw }) : null;
}
const day = (date: Date | null): string => (date ? date.toISOString().slice(0, 10) : "");

/**
 * Récapitulatif des paiements d'opérateurs (Algérie Télécom, Ooredoo, Mobilis) : lu dans les factures fournisseurs (état et date de
 * règlement) et dans les demandes de paiement (mois payés saisis). Rien ne se saisit ici : tout vient des factures et des demandes.
 * Ouvert à tout utilisateur connecté, mais seules les lignes d'opérateurs sont lues.
 */
export async function telecomRecap(actor: AuthUser): Promise<ActionResult<TelecomItem[]>> {
  if (!actor) return fail("Votre session a expiré, reconnectez-vous.", "UNAUTHENTICATED");
  try {
    const [invoices, requests] = await Promise.all([
      db.invoice.findMany({
        where: { sens: "DEBIT", origine: { not: "rh" }, status: { not: "ANNULE" }, OR: WORDS.map((word) => ({ tiers: { contains: word, mode: "insensitive" as const } })) },
        select: { id: true, legacyId: true, numero: true, tiers: true, libelle: true, periode: true, status: true, dateFacture: true, dateOperation: true, montant: true, extra: true },
      }),
      db.paymentRequest.findMany({
        where: { archived: false, OR: WORDS.map((word) => ({ beneficiaire: { contains: word, mode: "insensitive" as const } })) },
        select: { id: true, ref: true, num: true, beneficiaire: true, montant: true, date: true, invoiceIds: true, extra: true, nature: true },
      }),
    ]);
    const monthsByInvoice = new Map<string, ReturnType<typeof readDpMonths>>();
    for (const request of requests) {
      const months = readDpMonths(request.extra);
      if (months) for (const id of jsonList(request.invoiceIds)) monthsByInvoice.set(id, months);
    }
    const linked = new Set(requests.flatMap((request) => jsonList(request.invoiceIds)));
    const items: TelecomItem[] = [];
    for (const invoice of invoices) {
      const operateur = operatorOf(invoice.tiers);
      if (!operateur) continue;
      const dateFacture = day(invoice.dateFacture);
      const payeLe = day(invoice.dateOperation);
      const reference = invoice.dateFacture ?? invoice.dateOperation ?? new Date();
      const fallbackYear = reference.getUTCFullYear();
      const fromDp = monthsByInvoice.get(invoice.legacyId) ?? readExtraMonths(invoice.extra);
      let months: string[] = [];
      let monthsFrom: TelecomItem["monthsFrom"] = "aucun";
      if (fromDp) {
        months = monthsBetween(fromDp.periode, fromDp.periodeFin);
        monthsFrom = "demande";
      } else {
        const text = monthsFromText(`${invoice.libelle} ${invoice.periode}`, fallbackYear, reference.getUTCMonth() + 1);
        if (text.length > 0) {
          months = text;
          monthsFrom = "libelle";
        } else if (dateFacture) {
          // Aucun mois écrit : on retient le mois de la date de facture, signalé comme « déduit ».
          months = [dateFacture.slice(0, 7)];
          monthsFrom = "date";
        }
      }
      // Algérie Télécom : « ligne fixe » seulement si le libellé le dit ou cite un numéro en 023 ; tout le reste est de la voix IP.
      const ligne = operateur === "Algérie Télécom" ? (AT_LINES.find((name) => name === fromDp?.ligne) ?? AT_LINES.find((name) => name === readExtraLine(invoice.extra)) ?? (lineOf(`${invoice.libelle} ${invoice.periode} ${invoice.tiers}`) || "Voix IP")) : "";
      items.push({ id: invoice.id, source: "Facture fournisseur", href: `/factures/${invoice.id}`, operateur, ligne, ref: invoice.numero, libelle: invoice.libelle, montant: Number(invoice.montant), months, monthsFrom, dateFacture, payeLe, paye: invoice.status === "REGLE" });
    }
    for (const request of requests) {
      // Une demande reliée à une facture est déjà comptée par la facture (état et date de règlement fiables).
      if (jsonList(request.invoiceIds).some((id) => linked.has(id) && invoices.some((invoice) => invoice.legacyId === id))) continue;
      const operateur = operatorOf(request.beneficiaire);
      const dp = readDpMonths(request.extra);
      if (!operateur || !dp) continue;
      items.push({ id: request.id, source: "Demande de paiement", href: `/demandes/${request.id}`, operateur, ligne: operateur === "Algérie Télécom" ? (AT_LINES.find((name) => name === dp.ligne) ?? "Voix IP") : "", ref: request.ref || `DP ${request.num}`, libelle: request.nature, montant: Number(request.montant), months: monthsBetween(dp.periode, dp.periodeFin), monthsFrom: "demande", dateFacture: day(request.date), payeLe: "", paye: false });
    }
    return ok(items);
  } catch (error) {
    console.error("[telecom] récapitulatif :", error);
    return fail("Le récapitulatif télécom n'a pas pu être lu.", "DATABASE");
  }
}
