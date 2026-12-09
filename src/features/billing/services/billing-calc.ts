import { BDG_FRAIS_DOSSIER, bdgBases, MODELS, fraisUnitaire, presetById, r2, num, type BillingColumn, type BillingModel, type BillingPreset, type BillingRow, type BillingTotals, type ComputedRow } from "@/features/billing/config";
import type { BillingComputation, BillingDraft } from "@/features/billing/types";
import { MONTHS_FR } from "@/utils/dates";

/** Modèle d'un préréglage. */
export function modelOf(preset: BillingPreset): BillingModel {
  return MODELS[preset.m] ?? (MODELS.hono as BillingModel);
}

/** Colonnes affichées (pour une facture BDG seule, on retire les colonnes de l'autre facture). */
export function visibleColumns(draft: Pick<BillingDraft, "preset" | "bdgType">): BillingColumn[] {
  const preset = presetById(draft.preset);
  const model = modelOf(preset);
  if (preset.m !== "bdgpair") return model.cols;
  if (draft.bdgType === "deb") return model.cols.filter((col) => !["pu", "ft"].includes(col.k));
  if (draft.bdgType === "fra") return model.cols.filter((col) => col.k !== "mt");
  return model.cols;
}

/** Intitulé d'une colonne (personnalisé par le préréglage le cas échéant). */
export function columnLabel(preset: BillingPreset, col: BillingColumn): string {
  return preset.cols?.[col.k] ?? (col.k === "des" && preset.colLbl ? preset.colLbl : col.l);
}

/** Calcule les colonnes calculées et les totaux (HT, TVA 19 %, TTC) d'une facture. */
export function computeBilling(draft: Pick<BillingDraft, "preset" | "rows" | "bdgType"> & { details?: Readonly<Record<string, string>> }): BillingComputation {
  const preset = presetById(draft.preset);
  const model = modelOf(preset);
  const rows: ComputedRow[] = draft.rows.map((row) => {
    const out: ComputedRow = { ...row };
    for (const col of model.cols) if (col.calc) out[col.k] = col.calc(row);
    return out;
  });
  let totals: BillingTotals;
  if (model.totals) {
    totals = model.totals(draft.rows.filter((row) => !row.info), draft.details);
  } else {
    const base = model.htRows ? model.htRows(rows) : rows;
    const ht = r2(base.reduce((sum, row) => sum + num(row[model.ht ?? "ht"]), 0));
    const tva = r2(ht * 0.19);
    totals = { lines: [["TOTAL HT", ht], ["TVA 19 %", tva], ["TOTAL TTC", r2(ht + tva), true]], ht, tva, ttc: r2(ht + tva) };
    if (preset.m === "mens") {
      // Récapitulatif du modèle MLA : mensualité, total retraits (si présents), puis total HT, TVA, TTC.
      const headingAt = rows.findIndex((row, index) => index > 0 && Boolean(row.info) && /retir/i.test(String(row.des)));
      const billed = rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.info);
      const monthly = billed.filter(({ index }) => headingAt < 0 || index < headingAt);
      const withdrawn = billed.filter(({ index }) => headingAt >= 0 && index > headingAt);
      const sum = (list: typeof billed): number => r2(list.reduce((total, { row }) => total + num(row.ht), 0));
      const recap: BillingTotals["lines"] = [[String(monthly[0]?.row.des ?? "Mensualité").trim(), sum(monthly)]];
      if (withdrawn.length) recap.push(["Total retrait véhicule", sum(withdrawn)]);
      totals = { ...totals, lines: [...recap, ...totals.lines] };
    }
  }
  if (preset.m === "bdgpair" && draft.bdgType !== "pair") {
    const debOnly = draft.bdgType === "deb";
    const part = (debOnly ? totals.deb : totals.fra) ?? { ht: 0, tva: 0, ttc: 0 };
    totals = {
      ...totals,
      lines: debOnly
        ? [["Débours HT", part.ht], ["TVA 19 %", part.tva], ["Facture débours TTC", part.ttc, true]]
        : [["Frais de gestion HT", part.ht], ["TVA 19 %", part.tva], ["Facture frais de gestion TTC", part.ttc, true]],
      ht: part.ht,
      tva: part.tva,
      ttc: part.ttc,
    };
  }
  return { rows, totals };
}

/** « 2026-09 » → « SEPTEMBRE 2026 ». */
export function periodLabel(month: string): string {
  const [year, mm] = month.split("-");
  const name = MONTHS_FR[Number(mm) - 1];
  return name && year ? `${name.toUpperCase()} ${year}` : "";
}

/** Prochain numéro « client » (« GAM 26-000057 », six chiffres) à partir des numéros déjà utilisés. */
export function nextClientNumber(prefix: string, year: number, used: string[]): string {
  const yy = String(year).slice(2);
  const pattern = new RegExp(`${yy}\\s*-?\\s*0*(\\d{1,6})\\s*$`);
  let max = 0;
  for (const value of used) {
    const match = value.replace(/\s+/g, " ").match(pattern);
    if (match?.[1] && Number(match[1]) < 5000) max = Math.max(max, Number(match[1]));
  }
  return `${prefix.replace(/26/, yy)}${String(max + 1).padStart(6, "0")}`;
}

/** Prochains numéros BDG TRUST (« TRUST 012-2026 BDG ») — débours puis frais. */
export function nextTrustBdgNumbers(year: number, used: string[]): [string, string] {
  const pattern = new RegExp(`TRUST\\s*0*(\\d{1,6})\\s*[-/ ]\\s*${year}\\s*BDG`, "ig");
  let max = 0;
  for (const value of used) for (const match of value.matchAll(pattern)) max = Math.max(max, Number(match[1]));
  const make = (k: number): string => `TRUST ${String(max + k).padStart(6, "0")}-${year} BDG`;
  return [make(1), make(2)];
}

/** Prochains numéros BDG CAAT (« CAAT 26-41BDG ») — débours puis frais. */
export function nextCaatBdgNumbers(year: number, used: string[]): [string, string] {
  const yy = String(year).slice(2);
  const pattern = new RegExp(`${yy}\\s*-?\\s*0*(\\d{1,6})\\s*(?:&\\s*\\d+\\s*)?BDG`, "i");
  let max = 0;
  for (const value of used) {
    const match = value.match(pattern);
    if (match?.[1]) max = Math.max(max, Number(match[1]));
    const second = value.match(/&\s*(\d+)\s*BDG/i);
    if (second?.[1]) max = Math.max(max, Number(second[1]));
  }
  return [`CAAT ${yy}-${String(max + 1).padStart(6, "0")}BDG`, `CAAT ${yy}-${String(max + 2).padStart(6, "0")}BDG`];
}

/** Prochain numéro de facture globale BDG GAM (« 019-2026 AB »). */
export function nextGamAbNumber(year: number, used: string[]): string {
  const first = new RegExp(`AB\\s*0*(\\d{1,6})\\s*[-/]\\s*${year}`, "i");
  const second = new RegExp(`(?:^|\\D)0*(\\d{1,6})\\s*[-/ ]?\\s*${year}\\s*AB`, "i");
  let max = 0;
  for (const value of used) {
    const match = value.match(first) ?? value.match(second);
    if (match?.[1]) max = Math.max(max, Number(match[1]));
  }
  return `${String(max + 1).padStart(6, "0")}-${year} AB`;
}

/** Libellé de la ligne au suivi (« Honoraire … {P} »). */
export function trackingLabel(preset: BillingPreset, draft: BillingDraft): string {
  const dossiers = draft.rows.filter((row) => String(row.dos ?? "").trim()).length;
  return (preset.lib ?? "{O} {P}")
    .replace("{N}", dossiers ? String(dossiers) : "")
    .replace("{P}", draft.perTxt)
    .replace("{S}", draft.succ)
    .replace("{SIN}", draft.details.sinistre ?? "")
    .replace("{O}", draft.objet)
    .replace(/\s+/g, " ")
    .trim();
}

/** Lignes vides d'un préréglage. */
export function presetRows(preset: BillingPreset): BillingRow[] {
  return (preset.rows ?? [preset.row ?? {}]).map((row) => ({ ...row }));
}

/** Alerte de contrôle d'une facture BDG (affichée en rouge dans l'éditeur). */
export interface BillingWarning {
  /** Ligne concernée (0 = première), ou null pour une alerte sur toute la facture. */
  row: number | null;
  text: string;
}

/**
 * Contrôle d'une facture BDG « débours + frais de gestion » : nombre de dossiers renseigné et entier, frais par dossier égal à 800 DA HT,
 * frais de gestion jamais supérieurs aux débours (ligne par ligne et au total). Ne bloque rien : signale seulement.
 */
export function bdgWarnings(draft: Pick<BillingDraft, "preset" | "rows" | "bdgType"> & { details?: Readonly<Record<string, string>> }): BillingWarning[] {
  const preset = presetById(draft.preset);
  if (preset.m !== "bdgpair" || draft.bdgType === "deb") return [];
  const out: BillingWarning[] = [];
  const bases = bdgBases(draft.rows, draft.details);
  const manualFrais = Boolean(String(draft.details?.fraisNb ?? "").trim() || num(draft.details?.fraisPu) > 0);
  if (!manualFrais) draft.rows.forEach((row, index) => {
    const nb = num(row.nb);
    const mt = num(row.mt);
    const unit = fraisUnitaire(row);
    if (!nb && !mt && !String(row.ag ?? "").trim()) return;
    const label = String(row.ag ?? "").trim() || `Ligne ${index + 1}`;
    if (!Number.isInteger(nb) || nb < 0) out.push({ row: index, text: `${label} : le nombre de dossiers (${row.nb || "vide"}) doit être un nombre entier.` });
    else if (nb === 0 && draft.bdgType !== "deb") out.push({ row: index, text: `${label} : nombre de dossiers manquant, donc aucun frais de gestion.` });
    if (unit !== BDG_FRAIS_DOSSIER) out.push({ row: index, text: `${label} : frais par dossier de ${unit} DA HT au lieu de ${BDG_FRAIS_DOSSIER} DA HT.` });
    const ft = r2(nb * unit);
    if (!manualFrais && draft.bdgType !== "fra" && mt > 0 && ft > mt) out.push({ row: index, text: `${label} : frais de gestion (${ft} DA) supérieurs aux débours (${mt} DA).` });
  });
  const deb = bases.debHT;
  const fra = bases.fraHT;
  if (manualFrais) {
    if (!Number.isInteger(bases.nb) || bases.nb < 0) out.push({ row: null, text: `Nombre total de dossiers (${bases.nb}) : il doit être un nombre entier.` });
    if (bases.unit !== BDG_FRAIS_DOSSIER) out.push({ row: null, text: `Frais par dossier de ${bases.unit} DA HT au lieu de ${BDG_FRAIS_DOSSIER} DA HT.` });
  }
  if (draft.bdgType !== "fra" && deb > 0 && fra > deb) out.push({ row: null, text: `Frais de gestion HT (${r2(fra)} DA) supérieurs aux débours HT (${r2(deb)} DA) : les frais ne peuvent jamais dépasser les débours.` });
  return out;
}
