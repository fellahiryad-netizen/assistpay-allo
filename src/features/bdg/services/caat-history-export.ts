import { writeWorkbook, type SheetToWrite } from "@/lib/spreadsheet";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { num, presetById } from "@/features/billing/config";
import { computeBilling, periodLabel } from "@/features/billing/services/billing-calc";
import type { BillingDraft } from "@/features/billing/types";
import { fail, ok, type ActionResult } from "@/types";

/** Fichier Excel généré. */
export interface CaatHistoryFile {
  name: string;
  bytes: Uint8Array;
}

const plain = (text: string): string => text.normalize("NFD").replace(/[̀-ͯ]/g, "");
const MONEY = [3, 4, 5, 6, 7, 8];

/**
 * Feuilles d'un mois de factures BDG CAAT par succursale : un récapitulatif (une ligne par succursale, débours et frais HT / TVA / TTC)
 * puis une feuille par succursale avec ses agences. Les montants viennent du calcul de la facture (computeBilling), sans règle propre.
 */
export function buildCaatMonthSheets(drafts: readonly BillingDraft[]): SheetToWrite[] {
  const computed = drafts.map((draft) => {
    const rows = draft.rows.filter((row) => !row.info && Object.entries(row).some(([key, value]) => key !== "info" && String(value ?? "").trim()));
    const totals = computeBilling({ preset: draft.preset, rows, bdgType: "pair", details: draft.details }).totals;
    return { draft, rows, totals };
  });
  const recap: SheetToWrite["rows"] = [["Succursale", "Facture débours", "Facture frais de gestion", "Nb dossiers", "Débours HT", "Débours TVA", "Débours TTC", "Frais HT", "Frais TTC"]];
  let sumDeb = 0;
  let sumFra = 0;
  let sumDebTtc = 0;
  let sumFraTtc = 0;
  let sumDeb2 = 0;
  for (const { draft, rows, totals } of computed) {
    const nb = rows.reduce((total, row) => total + num(row.nb), 0);
    const deb = totals.deb ?? { ht: 0, tva: 0, ttc: 0 };
    const fra = totals.fra ?? { ht: 0, tva: 0, ttc: 0 };
    recap.push([draft.succ || draft.cli.nom, draft.num, draft.num2 ?? "", nb, deb.ht, deb.tva, deb.ttc, fra.ht, fra.ttc]);
    sumDeb += deb.ht;
    sumDeb2 += deb.tva;
    sumDebTtc += deb.ttc;
    sumFra += fra.ht;
    sumFraTtc += fra.ttc;
  }
  recap.push(["TOTAL", "", "", null, sumDeb, sumDeb2, sumDebTtc, sumFra, sumFraTtc]);
  const sheets: SheetToWrite[] = [{ name: "Récapitulatif", rows: recap, widths: [24, 20, 24, 12, 16, 16, 16, 16, 16], moneyCols: MONEY }];
  const used = new Set<string>(["Récapitulatif"]);
  for (const { draft, rows, totals } of computed) {
    const base = plain(draft.succ || "Succursale").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Succursale";
    let name = base;
    for (let i = 2; used.has(name); i += 1) name = `${base.slice(0, 26)} ${i}`;
    used.add(name);
    const deb = totals.deb ?? { ht: 0, tva: 0, ttc: 0 };
    const fra = totals.fra ?? { ht: 0, tva: 0, ttc: 0 };
    const grid: SheetToWrite["rows"] = [
      [`BDG CAAT – ${draft.succ} – ${draft.perTxt || periodLabel(draft.per)}`],
      [`Facture débours : ${draft.num}${draft.num2 ? `   Facture frais de gestion : ${draft.num2}` : ""}`],
      [],
      ["Agence", "Nb dossiers", "Débours HT"],
      ...rows.map((row) => [row.ag ?? "", num(row.nb), num(row.mt)]),
      [],
      ["Débours HT", null, deb.ht],
      ["Débours TVA 19 %", null, deb.tva],
      ["Débours TTC", null, deb.ttc],
      ["Frais de gestion HT", null, fra.ht],
      ["Frais de gestion TTC", null, fra.ttc],
    ];
    sheets.push({ name, rows: grid, widths: [34, 14, 18], moneyCols: [2] });
  }
  return sheets;
}

/** Excel d'un mois de factures BDG CAAT (une ou plusieurs succursales), refait à partir des factures établies. */
export async function exportCaatMonth(actor: AuthUser, ids: readonly string[]): Promise<ActionResult<CaatHistoryFile>> {
  const guard = requireAccess(actor, "BDG");
  if (!guard.success) return guard;
  if (ids.length === 0) return fail("Indiquez au moins une facture BDG CAAT.", "VALIDATION");
  const { getIssued } = await import("@/features/billing/services/billing-service");
  const { logAction } = await import("@/features/journal/services/journal-service");
  const drafts: BillingDraft[] = [];
  for (const id of ids.slice(0, 40)) {
    const issued = await getIssued(actor, id);
    if (!issued.success) return issued;
    if (presetById(issued.data.draft.preset).id !== "c_bdg") return fail(`La facture ${issued.data.draft.num} n'est pas une facture BDG CAAT par succursale.`, "VALIDATION");
    drafts.push(issued.data.draft);
  }
  const label = plain(drafts[0]?.perTxt || periodLabel(drafts[0]?.per ?? "") || "PERIODE").replace(/\s+/g, "_");
  const suffix = drafts.length === 1 ? `_${plain(drafts[0]?.succ ?? "").replace(/[^\w-]+/g, "_")}` : "";
  await logAction(actor, "Export Excel BDG CAAT par succursale", drafts.map((draft) => draft.num).join(" / "));
  return ok({ name: `BDG_CAAT_${label}${suffix}.xlsx`, bytes: writeWorkbook(buildCaatMonthSheets(drafts)) });
}
