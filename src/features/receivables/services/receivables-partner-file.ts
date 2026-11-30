import { writeWorkbook, type SheetToWrite } from "@/lib/spreadsheet";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { ACTIVITY_LABELS, type ReceivableActivity } from "@/features/receivables/lib/company";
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
    // Assistance et BDG sont présentés séparément, puis additionnés.
    const order: ReceivableActivity[] = ["ASSISTANCE", "BDG", "AUTRE"];
    const flat = detail.branches.flatMap((branch) => branch.invoices.map((invoice) => ({ branch: branch.label, ...invoice, activity: invoice.activity ?? "AUTRE" })));
    const activities = order.filter((activity) => flat.some((invoice) => invoice.activity === activity));
    const sum = (rows: typeof flat): number => round2(rows.reduce((total, invoice) => total + invoice.amount, 0));
    const header: Array<string> = ["Succursale"];
    for (const activity of activities) header.push(`${ACTIVITY_LABELS[activity]} (factures)`, `${ACTIVITY_LABELS[activity]} (DA)`);
    header.push("Total factures", "Total (DA)");
    const money = header.map((_, index) => index).filter((index) => index > 0 && index % 2 === 0);
    const summary: SheetToWrite = {
      name: "Situation",
      widths: [34, ...header.slice(1).map(() => 20)],
      moneyCols: money,
      rows: [
        ["EURL ALLO ASSISTANCE"],
        [`Factures en attente de règlement — ${partner}`],
        [`Situation au ${formatDate(asOf)}`],
        [],
        header,
        ...detail.branches.map((branch): Array<string | number> => {
          const mine = flat.filter((invoice) => invoice.branch === branch.label);
          const row: Array<string | number> = [branch.label];
          for (const activity of activities) {
            const part = mine.filter((invoice) => invoice.activity === activity);
            row.push(part.length, sum(part));
          }
          row.push(mine.length, sum(mine));
          return row;
        }),
        (() => {
          const row: Array<string | number> = ["TOTAL"];
          for (const activity of activities) {
            const part = flat.filter((invoice) => invoice.activity === activity);
            row.push(part.length, sum(part));
          }
          row.push(count, total);
          return row;
        })(),
        [],
        [signature],
      ],
    };
    const lines: SheetToWrite["rows"] = [];
    for (const activity of activities) {
      const part = flat.filter((invoice) => invoice.activity === activity);
      lines.push([`${ACTIVITY_LABELS[activity].toUpperCase()}`, "", "", "", "", ""]);
      for (const branch of detail.branches) {
        const mine = part.filter((invoice) => invoice.branch === branch.label);
        for (const invoice of mine) lines.push([branch.label, invoice.numero, invoice.libelle, invoice.periode, excelDate(invoice.date), invoice.amount]);
        if (mine.length > 0) lines.push([`Sous-total ${branch.label}`, `${mine.length} facture(s)`, "", "", "", sum(mine)]);
      }
      lines.push([`TOTAL ${ACTIVITY_LABELS[activity].toUpperCase()}`, `${part.length} facture(s)`, "", "", "", sum(part)]);
      lines.push([]);
    }
    const detailSheet: SheetToWrite = {
      name: "Détail des factures",
      widths: [28, 24, 56, 18, 14, 20],
      moneyCols: [5],
      rows: [[`${partner} — détail des factures en attente au ${formatDate(asOf)}`], [], ["Succursale", "N° facture", "Libellé", "Période", "Date de facture", "Montant (DA)"], ...lines, ["TOTAL GÉNÉRAL", `${count} facture(s)`, "", "", "", total], [], [signature]],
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
