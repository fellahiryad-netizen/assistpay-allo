import type { SheetCell } from "@/lib/spreadsheet";
import { round2 } from "@/utils/amounts";

/** Dossier refacturé : une ligne de l'annexe d'une facture de refacturation des passifs. */
export interface PassifDossier {
  /** N° de dossier (clé unique : un dossier ne se refacture qu'une fois). */
  dos: string;
  /** Date d'ouverture `AAAA-MM-JJ`. */
  dt: string;
  pol: string;
  ag: string;
  succ: string;
  mat: string;
  nom: string;
  veh: string;
  nat: string;
  ws: string;
  cs: string;
  wd: string;
  cd: string;
  pres: string;
  km: number;
  /** Montant HT en DA. */
  ht: number;
}

/** Résultat de la lecture d'un détail Excel de refacturation. */
export interface PassifSheetResult {
  dossiers: PassifDossier[];
  /** Total HT inscrit dans le fichier (ligne TOTAL), ou null. */
  fileTotal: number | null;
  /** Période inscrite dans le fichier (« Période du … au … »), ou vide. */
  periode: string;
  /** N° de facture cité en tête de l'annexe, ou vide. */
  facture: string;
  warnings: string[];
}

const plain = (value: SheetCell): string => (value === null || value === undefined ? "" : value instanceof Date ? "" : String(value).trim());
const key = (value: SheetCell): string => plain(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function toIso(value: SheetCell): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // Les dates Excel sont lues en UTC à minuit : on garde le jour tel quel.
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
  }
  const text = plain(value);
  const slash = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (slash?.[1] && slash[2] && slash[3]) return `${slash[3]}-${slash[2].padStart(2, "0")}-${slash[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

function toNumber(value: SheetCell): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number(plain(value).replace(/\s|\u00a0/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Clé de comparaison d'un n° de dossier (« A136018 » et « a 136018 » sont le même dossier). */
export function dossierKey(value: string): string {
  return key(value);
}

const COLUMNS: ReadonlyArray<[keyof PassifDossier, string[]]> = [
  ["dos", ["NDOSSIER", "DOSSIER"]],
  ["dt", ["DATEDOUVERTURE", "DATE"]],
  ["pol", ["NPOLICE", "POLICE"]],
  ["ag", ["AGENCE"]],
  ["succ", ["SUCCURSALE"]],
  ["mat", ["IMMATRICULATION", "MATRICULE"]],
  ["nom", ["ASSURE", "NOM"]],
  ["veh", ["VEHICULE"]],
  ["nat", ["NATURE"]],
  ["ws", ["WILAYASURVENANCE"]],
  ["cs", ["COMMUNESURVENANCE"]],
  ["wd", ["WILAYADESTINATION"]],
  ["cd", ["COMMUNEDESTINATION"]],
  ["pres", ["PRESTATION"]],
  ["km", ["KM"]],
  ["ht", ["MONTANTHTDA", "MONTANTHT"]],
];

/**
 * Lit la feuille de détail d'une refacturation de passifs (colonnes : n° dossier, date d'ouverture, police, agence, succursale,
 * immatriculation, assuré, véhicule, nature, wilaya et commune de survenance et de destination, prestation, km, montant HT).
 * La ligne d'en-tête est cherchée par ses titres ; la lecture s'arrête à la ligne « TOTAL » ou à la première ligne sans n° de dossier.
 * Un même n° de dossier n'est gardé qu'une fois (les répétitions sont signalées).
 */
export function parsePassifSheet(rows: readonly SheetCell[][]): PassifSheetResult {
  const warnings: string[] = [];
  const headerIndex = rows.findIndex((row) => row.some((cell) => key(cell) === "NDOSSIER") && row.some((cell) => key(cell).startsWith("MONTANTHT")));
  if (headerIndex < 0) return { dossiers: [], fileTotal: null, periode: "", facture: "", warnings: ["Colonnes « N° dossier » et « Montant HT » introuvables : ce n'est pas le détail d'une refacturation."] };
  const header = rows[headerIndex] ?? [];
  const at = new Map<keyof PassifDossier, number>();
  for (const [field, labels] of COLUMNS) {
    const index = header.findIndex((cell) => labels.includes(key(cell)));
    if (index >= 0) at.set(field, index);
  }
  const cell = (row: readonly SheetCell[], field: keyof PassifDossier): SheetCell => {
    const index = at.get(field);
    return index === undefined ? null : (row[index] ?? null);
  };
  const dossiers: PassifDossier[] = [];
  const seen = new Set<string>();
  let fileTotal: number | null = null;
  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    const first = row.find((value) => plain(value) !== "");
    if (first !== undefined && key(first) === "TOTAL") {
      fileTotal = toNumber(row.slice(1).find((value) => typeof value === "number") ?? null);
      break;
    }
    const dos = plain(cell(row, "dos"));
    if (!dos) {
      if (row.some((value) => plain(value) !== "")) warnings.push(`Ligne ${i + 1} ignorée : pas de n° de dossier.`);
      continue;
    }
    if (seen.has(dossierKey(dos))) {
      warnings.push(`Dossier ${dos} présent plusieurs fois dans le fichier : une seule ligne est gardée.`);
      continue;
    }
    seen.add(dossierKey(dos));
    dossiers.push({
      dos,
      dt: toIso(cell(row, "dt")),
      pol: plain(cell(row, "pol")),
      ag: plain(cell(row, "ag")),
      succ: plain(cell(row, "succ")),
      mat: plain(cell(row, "mat")),
      nom: plain(cell(row, "nom")),
      veh: plain(cell(row, "veh")),
      nat: plain(cell(row, "nat")),
      ws: plain(cell(row, "ws")),
      cs: plain(cell(row, "cs")),
      wd: plain(cell(row, "wd")),
      cd: plain(cell(row, "cd")),
      pres: plain(cell(row, "pres")),
      km: toNumber(cell(row, "km")),
      ht: round2(toNumber(cell(row, "ht"))),
    });
  }
  const head = rows.slice(0, headerIndex).flat().map(plain).filter(Boolean);
  const facture = head.map((text) => text.match(/factures?\s*N°\s*([A-Z0-9/-]+)/i)?.[1] ?? "").find(Boolean) ?? "";
  const periode = head.find((text) => /^p[ée]riode/i.test(text)) ?? "";
  if (dossiers.some((item) => item.ht <= 0)) warnings.push("Certains dossiers n'ont pas de montant HT.");
  return { dossiers, fileTotal, periode, facture, warnings };
}

/** Nombre de dossiers et total HT d'une annexe. */
export function annexeTotals(dossiers: readonly PassifDossier[]): { nb: number; ht: number } {
  return { nb: dossiers.length, ht: round2(dossiers.reduce((sum, item) => sum + item.ht, 0)) };
}

/** Dossier déjà refacturé sur une autre facture. */
export interface AlreadyBilled {
  dos: string;
  /** N° de la facture qui l'a déjà refacturé. */
  facture: string;
}

/**
 * Sépare les dossiers à refacturer de ceux déjà refacturés.
 * `billed` : n° de dossier (clé normalisée) → n° de la facture qui le porte déjà.
 */
export function splitAlreadyBilled(dossiers: readonly PassifDossier[], billed: ReadonlyMap<string, string>): { fresh: PassifDossier[]; already: AlreadyBilled[] } {
  const fresh: PassifDossier[] = [];
  const already: AlreadyBilled[] = [];
  for (const item of dossiers) {
    const facture = billed.get(dossierKey(item.dos));
    if (facture) already.push({ dos: item.dos, facture });
    else fresh.push(item);
  }
  return { fresh, already };
}
