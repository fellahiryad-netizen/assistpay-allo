import { writePartnerWorkbook } from "@/lib/spreadsheet";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { ACTIVITY_LABELS, type ReceivableActivity } from "@/features/receivables/lib/company";
import { parseScope, scopeLabel } from "@/features/receivables/lib/detail";
import { excludeFromReport, isExcludedFromReport } from "@/features/receivables/lib/report";
import type { ReceivablesQuery } from "@/features/receivables/schemas";
import type { ReceivablesFile } from "@/features/receivables/services/receivables-export";
import { getReceivableDetail, getSettledInvoices } from "@/features/receivables/services/receivables-service";
import { fail, ok, type ActionResult } from "@/types";
import { round2 } from "@/utils/amounts";
import { formatDA, formatDate } from "@/utils/format";

/**
 * Fichier Excel de l'état des règlements d'un partenaire, à envoyer à sa direction financière (DFC) :
 * une feuille de situation (en attente et réglé, par succursale), le détail des factures en attente et le détail des factures réglées (n° de facture, libellé, période, date, date et référence du règlement, montant).
 * Aucune donnée interne (ancienneté, relances). Les factures réglées directement au client (TDA) sont écartées.
 * Signé du nom du compte connecté. Droits : factures partenaires et bouton d'export ; l'export est écrit au journal.
 */
export async function exportPartnerFile(actor: AuthUser, query: ReceivablesQuery): Promise<ActionResult<ReceivablesFile>> {
  const allowed = requireAccess(actor, "A_EXPORT", "EDIT");
  if (!allowed.success) return allowed;
  const result = await getReceivableDetail(actor, { ...query, anc: undefined });
  if (!result.success) return result;
  try {
    const detail = excludeFromReport(result.data.detail);
    const asOf = result.data.asOf;
    const partner = scopeLabel(detail.scope);
    const count = detail.branches.reduce((sum, branch) => sum + branch.count, 0);
    const total = round2(detail.branches.reduce((sum, branch) => sum + branch.amount, 0));
    const scope = parseScope(query.detail);
    const settledResult = scope ? await getSettledInvoices(actor, query, scope) : null;
    if (settledResult && !settledResult.success) return settledResult;
    const settledAll = (settledResult?.data ?? []).filter((invoice) => !isExcludedFromReport(invoice.numero));
    if (count === 0 && settledAll.length === 0) return fail(`Aucune facture en attente ni réglée pour ${partner}.`, "VALIDATION");
    // Assistance et BDG sont présentés séparément, puis additionnés.
    const order: ReceivableActivity[] = ["ASSISTANCE", "BDG", "AUTRE"];
    const flat = detail.branches.flatMap((branch) => branch.invoices.map((invoice) => ({ branch: branch.label, ...invoice, activity: invoice.activity ?? "AUTRE" })));
    const activities = order.filter((activity) => flat.some((invoice) => invoice.activity === activity));
    const sum = (rows: typeof flat): number => round2(rows.reduce((amount, invoice) => amount + invoice.amount, 0));
    const header: string[] = ["Succursale"];
    for (const activity of activities) header.push(`${ACTIVITY_LABELS[activity]} (factures)`, `${ACTIVITY_LABELS[activity]} (DA)`);
    header.push("Total factures", "Total (DA)");
    const rowOf = (label: string, rows: typeof flat): Array<string | number> => {
      const row: Array<string | number> = [label];
      for (const activity of activities) {
        const part = rows.filter((invoice) => invoice.activity === activity);
        row.push(part.length, sum(part));
      }
      row.push(rows.length, sum(rows));
      return row;
    };
    const summary = [header, ...detail.branches.map((branch) => rowOf(branch.label, flat.filter((invoice) => invoice.branch === branch.label))), rowOf("TOTAL", flat)];
    const cards = [
      { label: "Total à régler (DA)", value: total, money: true },
      ...activities.slice(0, 2).map((activity) => ({ label: `${ACTIVITY_LABELS[activity]} (DA)`, value: sum(flat.filter((invoice) => invoice.activity === activity)), money: true })),
    ];
    const sections = activities.map((activity) => {
      const part = flat.filter((invoice) => invoice.activity === activity);
      return {
        title: ACTIVITY_LABELS[activity],
        count: part.length,
        amount: sum(part),
        branches: detail.branches
          .map((branch) => {
            const mine = part.filter((invoice) => invoice.branch === branch.label);
            return { label: branch.label, amount: sum(mine), invoices: mine.map((invoice) => ({ numero: invoice.numero, libelle: invoice.libelle, periode: invoice.periode, date: invoice.date ? new Date(`${invoice.date}T12:00:00Z`) : null, amount: invoice.amount })) };
          })
          .filter((branch) => branch.invoices.length > 0),
      };
    });
    const settledBranches = [...new Set(settledAll.map((invoice) => invoice.branch))].sort((a, b) => a.localeCompare(b, "fr"));
    const settled = {
      count: settledAll.length,
      amount: round2(settledAll.reduce((amount, invoice) => amount + invoice.amount, 0)),
      branches: settledBranches.map((label) => {
        const mine = settledAll.filter((invoice) => invoice.branch === label);
        return {
          label,
          amount: round2(mine.reduce((amount, invoice) => amount + invoice.amount, 0)),
          invoices: mine.map((invoice) => ({ numero: invoice.numero, libelle: invoice.libelle, periode: invoice.periode, date: invoice.date ? new Date(`${invoice.date}T12:00:00Z`) : null, paidOn: invoice.paidOn ? new Date(`${invoice.paidOn}T12:00:00Z`) : null, mode: invoice.mode, reference: invoice.reference, amount: invoice.amount })),
        };
      }),
    };
    const bytes = await writePartnerWorkbook({ partner, asOf: formatDate(asOf), signedBy: actor.name, cards, summary, sections, count, amount: total, settled });
    await logAction(actor, "Extraction de l'état réglé et en attente (partenaire)", `${partner} – ${count} en attente (${formatDA(total)}) – ${settled.count} réglée(s) (${formatDA(settled.amount)})`, true);
    const slug = partner.replace(/[^A-Za-z0-9]+/g, "_");
    return ok({ name: `Etat_reglements_${slug}_${asOf}.xlsx`, bytes });
  } catch (error) {
    console.error("[receivables] fichier partenaire impossible :", error);
    return fail("Le fichier Excel n'a pas pu être préparé.", "DATABASE");
  }
}
