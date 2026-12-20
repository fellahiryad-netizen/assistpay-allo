import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AuthUser } from "@/features/access/types";
import { requireAccess } from "@/features/access/services/access-rules";
import { logAction } from "@/features/journal/services/journal-service";
import { companySlug } from "@/features/receivables/lib/company";
import { parseScope, scopeLabel } from "@/features/receivables/lib/detail";
import { drawEtatReglements, etatTotals, type EtatInvoice } from "@/features/receivables/lib/etat-reglements-pdf";
import { excludeFromReport, isExcludedFromReport } from "@/features/receivables/lib/report";
import type { ReceivablesQuery } from "@/features/receivables/schemas";
import { getReceivableDetail, getSettledInvoices } from "@/features/receivables/services/receivables-service";
import { fail, ok, type ActionResult } from "@/types";
import { formatDA } from "@/utils/format";

async function readAsset(file: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path.join(process.cwd(), "public", file)));
  } catch {
    return null;
  }
}

/**
 * État des règlements d'un partenaire en PDF (A4 paysage, charte Allo Assistance, logo du partenaire), à envoyer à sa direction :
 * tableau de bord réglé / en attente, puis détail des factures en attente et des factures réglées. Mêmes données et mêmes filtres
 * (compagnie, activité, année) que le fichier Excel pour la DFC ; les factures TDA sont écartées. Lecture seule, écrit au journal.
 */
export async function exportEtatReglementsPdf(actor: AuthUser, query: ReceivablesQuery): Promise<ActionResult<{ name: string; bytes: Uint8Array }>> {
  const allowed = requireAccess(actor, "A_EXPORT", "EDIT");
  if (!allowed.success) return allowed;
  const scope = parseScope(query.detail);
  if (!scope) return fail("Choisissez d'abord une compagnie.", "VALIDATION");
  const result = await getReceivableDetail(actor, { ...query, anc: undefined });
  if (!result.success) return result;
  const settledResult = await getSettledInvoices(actor, query, scope);
  if (!settledResult.success) return settledResult;
  try {
    const detail = excludeFromReport(result.data.detail);
    const partner = scopeLabel(detail.scope);
    const pending: EtatInvoice[] = detail.branches.flatMap((branch) => branch.invoices.map((invoice) => ({ branch: branch.label, numero: invoice.numero, libelle: invoice.libelle, periode: invoice.periode, date: invoice.date, amount: invoice.amount })));
    const settled: EtatInvoice[] = settledResult.data.filter((invoice) => !isExcludedFromReport(invoice.numero)).map((invoice) => ({ branch: invoice.branch, numero: invoice.numero, libelle: invoice.libelle, periode: invoice.periode, date: invoice.date, amount: invoice.amount, paidOn: invoice.paidOn, reference: invoice.reference }));
    if (pending.length === 0 && settled.length === 0) return fail(`Aucune facture en attente ni réglée pour ${partner}.`, "VALIDATION");
    const slug = companySlug(scope.company);
    const [logo, footer, company] = await Promise.all([readAsset("logo-allo.png"), readAsset("etats/pied.png"), readAsset(`partenaires/${slug}.png`)]);
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
    drawEtatReglements(doc, { partner, asOf: result.data.asOf, pending, settled }, { logo, footer, company }, new Date().toISOString(), actor.name);
    const totals = etatTotals({ pending, settled });
    await logAction(actor, "État des règlements en PDF (partenaire)", `${partner} – réglé ${formatDA(totals.settled)} – en attente ${formatDA(totals.pending)}`, true);
    return ok({ name: `Etat_reglements_${partner.replace(/[^A-Za-z0-9]+/g, "_")}_${result.data.asOf}.pdf`, bytes: new Uint8Array(doc.output("arraybuffer")) });
  } catch (error) {
    console.error("[receivables] état des règlements PDF impossible :", error);
    return fail("Le PDF n'a pas pu être généré.", "DATABASE");
  }
}
