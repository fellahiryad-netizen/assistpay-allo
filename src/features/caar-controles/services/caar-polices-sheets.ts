import { CAAR_STATUT_LABELS, caarMoisLabel, caarSuccLabel, type CaarPoliceRow, type CaarPolicesView } from "@/features/caar-controles/services/caar-polices";
import type { TableSheet } from "@/lib/spreadsheet";

const oui = (v: boolean | null): string => (v === null ? "Base activité absente" : v ? "Oui" : "Non");
const HEAD = ["Succursale", "Agence", "Mois", "Police", "Immatriculation", "Formule", "Part ALLO", "Origine", "Statut", "Réapparition", "Annulée", "Sinistre", "Remarque"];
const WIDTHS = [18, 11, 14, 22, 18, 24, 14, 14, 16, 20, 9, 18, 30];
const row = (x: CaarPoliceRow): Array<string | number | null> => [
  caarSuccLabel(x.succ),
  x.agence,
  caarMoisLabel(x.ym),
  x.police,
  x.immat,
  x.formule,
  x.allo,
  x.source === "base" ? "Avance 90 %" : "Régularisation",
  x.statut ? CAAR_STATUT_LABELS[x.statut] : "",
  x.reapparition.length ? `${x.reapparition.map(caarMoisLabel).join(", ")} (${x.reapparitionSource === "regul" ? "régul" : "avance"})` : "",
  x.annulee ? "Oui" : "Non",
  oui(x.sinistre),
  x.remarque,
];

/** Feuilles du classeur « polices » CAAR construites depuis le croisement (fonction pure). */
export function buildCaarPolicesSheets(view: CaarPolicesView): TableSheet[] {
  const detail = (name: string, rows: CaarPoliceRow[]): TableSheet => ({ name, header: HEAD, rows: rows.map(row), widths: WIDTHS, amountCols: [6] });
  const all = (pick: (b: CaarPolicesView["blocks"][number]) => CaarPoliceRow[]): CaarPoliceRow[] => view.blocks.flatMap(pick);
  const synth: TableSheet = {
    name: "Synthèse",
    header: ["Succursale", "Absentes de la régul", "dont reportées", "dont reportées probables", "dont annulées", "dont introuvables", "Polices annulées", "Avec sinistre", "Annulées + sinistre", "Mois sans régul conservée"],
    rows: view.blocks.map((b) => {
      const n = (f: (x: (typeof b.agences)[number]) => number): number => b.agences.reduce((a, x) => a + f(x), 0);
      return [caarSuccLabel(b.result.succ), n((x) => x.absentes), n((x) => x.reportees), n((x) => x.reporteesProbables), n((x) => x.annulees), n((x) => x.introuvables), n((x) => x.annuleesTotal), n((x) => x.sinistrees), n((x) => x.annuleesSinistre), b.result.moisSansRegul.map(caarMoisLabel).join(", ")];
    }),
    widths: [18, 20, 14, 22, 14, 16, 16, 14, 18, 30],
    totalLabel: "TOTAL",
    sumCols: [1, 2, 3, 4, 5, 6, 7, 8],
  };
  const agences: TableSheet = {
    name: "Synthèse agences",
    header: ["Succursale", "Agence", "Absentes", "Reportées", "Reportées probables", "Annulées (absentes)", "Introuvables", "Polices annulées", "Avec sinistre", "Annulées + sinistre"],
    rows: view.blocks.flatMap((b) => b.agences.map((a) => [caarSuccLabel(a.succ), a.agence, a.absentes, a.reportees, a.reporteesProbables, a.annulees, a.introuvables, a.annuleesTotal, a.sinistrees, a.annuleesSinistre])),
    widths: [18, 11, 12, 12, 18, 18, 14, 16, 14, 18],
    totalLabel: "TOTAL",
    sumCols: [2, 3, 4, 5, 6, 7, 8, 9],
  };
  return [
    synth,
    agences,
    detail("Non retrouvées", all((b) => b.result.absentes)),
    detail("Reportées", all((b) => b.result.absentes.filter((x) => x.statut === "REPORTEE" || x.statut === "REPORTEE_PROBABLE"))),
    detail("Annulées", all((b) => b.result.annulees)),
    detail("Sinistrées", all((b) => b.result.sinistrees)),
    detail("Annulées+sinistre", all((b) => b.result.annuleesSinistre)),
  ];
}
