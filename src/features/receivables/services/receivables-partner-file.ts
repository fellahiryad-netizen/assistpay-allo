import { writeWorkbook, type SheetToWrite } from "@/lib/spreadsheet";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { scopeLabel } from "@/features/receivables/lib/detail";
import { excludeFromReport } from "@/features/receivables/lib/report";
import type { ReceivablesQuery } from "@/features/receivables/schemas";
import type { ReceivablesFile } from "@/features/receivables/services/receivables-export";
import { getReceivableDetail } from "@/features/receivables/services/receivables-service";
import { fail, ok, type ActionResult } from "@/types";
import { round2 } from "@/utils/amounts";
import { formatDA, formatDate } from "@/utils/format";

function excelDate(iso: string | null): Date | "" {
  return iso ? new Date(`${iso}T12:00:00Z`) : "";
}

/**
 * Fichier Excel des paiements en attente d'un partenaire, à envoyer à sa direction financière (DFC) :
 * une feuille de situation par succursale et une feuille de détail (n° de facture, libellé, période, date, montant).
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
    if (count === 0) return fail(`Aucune facture en attente pour ${partner}.`, "VALIDATION");
    const signature = `Établi par ${actor.name}, le ${formatDate(asOf)}`;
    const summary: SheetToWrite = {
      name: "Situation",
      widths: [34, 14, 22],
      moneyCols: [2],
      rows: [
        ["EURL ALLO ASSISTANCE"],
        [`Factures en attente de règlement — ${partner}`],
        [`Situation au ${formatDate(asOf)}`],
        [],
        ["Succursale", "Factures", "Montant (DA)"],
        ...detail.branches.map((branch): Array<string | number> => [branch.label, branch.count, branch.amount]),
        ["TOTAL", count, total],
        [],
        [signature],
      ],
    };
    const lines: SheetToWrite["rows"] = [];
    for (const branch of detail.branches) {
      for (const invoice of branch.invoices) lines.push([branch.label, invoice.numero, invoice.libelle, invoice.periode, excelDate(invoice.date), invoice.amount]);
      lines.push([`Sous-total ${branch.label}`, `${branch.count} facture(s)`, "", "", "", branch.amount]);
    }
    const detailSheet: SheetToWrite = {
      name: "Détail des factures",
      widths: [28, 24, 56, 18, 14, 20],
      moneyCols: [5],
      rows: [[`${partner} — détail des factures en attente au ${formatDate(asOf)}`], [], ["Succursale", "N° facture", "Libellé", "Période", "Date de facture", "Montant (DA)"], ...lines, ["TOTAL", `${count} facture(s)`, "", "", "", total], [], [signature]],
    };
    const bytes = writeWorkbook([summary, detailSheet], { author: actor.name, title: `Factures en attente — ${partner}` });
    await logAction(actor, "Extraction des paiements en attente (partenaire)", `${partner} – ${count} facture(s) – ${formatDA(total)}`, true);
    const slug = partner.replace(/[^A-Za-z0-9]+/g, "_");
    return ok({ name: `Paiements_en_attente_${slug}_${asOf}.xlsx`, bytes });
  } catch (error) {
    console.error("[receivables] fichier partenaire impossible :", error);
    return fail("Le fichier Excel n'a pas pu être préparé.", "DATABASE");
  }
}
