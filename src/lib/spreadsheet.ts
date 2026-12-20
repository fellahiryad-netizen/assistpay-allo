import type ExcelJS from "exceljs";
import * as XLSX from "xlsx";

/** Cellule lue dans un classeur : texte, nombre, booléen, date ou vide. */
export type SheetCell = string | number | boolean | Date | null;

/** Feuille lue : nom et lignes (tableau de cellules). */
export interface SheetData {
  name: string;
  rows: SheetCell[][];
}

/** Cellule calculée par une formule Excel (valeur mise en cache comprise). */
export interface FormulaCell {
  f: string;
  v: number;
}

/** Feuille à écrire. */
export interface SheetToWrite {
  name: string;
  rows: Array<Array<string | number | Date | FormulaCell | null>>;
  /** Largeur des colonnes en caractères. */
  widths?: number[];
  /** Indices (à partir de 0) des colonnes dont les nombres s'affichent au format « 1 234 567,89 » (deux décimales). */
  moneyCols?: number[];
}

function toCell(value: unknown): SheetCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value;
  return String(value);
}

/**
 * Lit toutes les feuilles d'un fichier Excel (.xlsx, .xls) ou CSV.
 * Les lignes sont alignées sur A1 : `rows[0][0]` est toujours la cellule A1, même si la feuille commence plus loin.
 * Adaptateur d'infrastructure : les services reçoivent des lignes déjà lues.
 */
export function readWorkbook(bytes: Uint8Array): SheetData[] {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: true });
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    if (!sheet || !sheet["!ref"]) return { name, rows: [] };
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const raw: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true });
    const pad: SheetCell[] = Array.from({ length: range.s.c }, () => null);
    const rows: SheetCell[][] = Array.from({ length: range.s.r }, () => []);
    for (const row of raw) rows.push([...pad, ...row.map(toCell)]);
    return { name, rows };
  });
}

/** Valeur d'une cellule par son adresse (« E4 ») dans des lignes alignées sur A1. */
export function cellAt(rows: SheetCell[][], address: string): SheetCell {
  const { r, c } = XLSX.utils.decode_cell(address);
  return rows[r]?.[c] ?? null;
}

/** Écrit un classeur .xlsx et renvoie son contenu binaire ; `author` signe les propriétés du fichier. */
export function writeWorkbook(sheets: SheetToWrite[], options?: { author?: string; title?: string }): Uint8Array {
  const workbook = XLSX.utils.book_new();
  if (options?.author) workbook.Props = { Author: options.author, LastAuthor: options.author, Title: options.title ?? "", CreatedDate: new Date() };
  for (const sheet of sheets) {
    const rows = sheet.rows.map((row) => row.map((cell) => (cell !== null && typeof cell === "object" && "f" in cell ? { t: "n" as const, f: cell.f, v: cell.v } : cell)));
    const worksheet = XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
    for (const address of Object.keys(worksheet)) {
      if (address.startsWith("!")) continue;
      const cell = worksheet[address];
      if (cell && cell.t === "d") cell.z = "dd/mm/yyyy";
      if (cell && cell.t === "n" && sheet.moneyCols) {
        const column = XLSX.utils.decode_cell(address).c;
        if (sheet.moneyCols.includes(column)) cell.z = "#,##0.00";
      }
    }
    if (sheet.widths) worksheet["!cols"] = sheet.widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31));
  }
  const output: ArrayBuffer = XLSX.write(workbook, { type: "array", bookType: "xlsx", cellDates: true });
  return new Uint8Array(output);
}

/** Ligne d'un état d'agence : cellules affichées et montant HT lu (null si illisible). */
export interface EtatsRowSpec {
  cells: Array<string | number | null>;
  amount: number | null;
}

/** État d'une agence : feuille, lignes et totaux. */
export interface EtatsAgencySpec {
  name: string;
  sheet: string;
  rows: EtatsRowSpec[];
  ht: number;
  tva: number;
  ttc: number;
}

/** Contenu d'un classeur d'états par agence (modèle imprimable A4 paysage avec logo et pied de page). */
export interface EtatsWorkbookSpec {
  titre: string;
  titreGeneral: string;
  /** Taux de TVA en fraction (0,19). */
  taux: number;
  columns: string[];
  htIndex: number;
  agencies: EtatsAgencySpec[];
  /** Mention « Établi par … » ; vide pour ne rien afficher. */
  who: string;
  /** Marges haute et basse en centimètres. */
  marginTop: number;
  marginBottom: number;
  /** Images PNG du logo et du pied de page ; null pour un état sans papier en-tête. */
  logo: { data: Uint8Array; ratio: number } | null;
  footer: { data: Uint8Array; ratio: number } | null;
  /** null : tous les états ; -1 : récapitulatif seul ; n : l'agence n seule. */
  only: number | null;
}

const ETATS_CM = 28.3464567;
const etatsPx = (width: number): number => Math.trunc(width * 7 + 5);
const etatsPts = (width: number): number => etatsPx(width) * 0.75;
const etatsCol = (n: number): string => {
  let out = "";
  let k = n;
  while (k > 0) {
    out = String.fromCharCode(65 + ((k - 1) % 26)) + out;
    k = Math.floor((k - 1) / 26);
  }
  return out;
};
const ETATS_THIN = { style: "thin" as const };
const ETATS_BORDER = { top: ETATS_THIN, left: ETATS_THIN, bottom: ETATS_THIN, right: ETATS_THIN };
const ETATS_MED = { style: "medium" as const };
const etatsFill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

interface EtatsCellStyle {
  font?: Partial<ExcelJS.Font>;
  border?: Partial<ExcelJS.Borders>;
  fill?: ExcelJS.Fill;
  alignment?: Partial<ExcelJS.Alignment>;
  numFmt?: string;
}

function etatsStyle(cell: ExcelJS.Cell, style: EtatsCellStyle): void {
  if (style.font) cell.font = style.font;
  if (style.border) cell.border = style.border;
  if (style.fill) cell.fill = style.fill;
  if (style.alignment) cell.alignment = style.alignment;
  if (style.numFmt) cell.numFmt = style.numFmt;
}

const etatsFont = (bold: boolean, size = 11): Partial<ExcelJS.Font> => ({ name: "Arial", size, bold });

/**
 * Écrit le classeur des états par agence : récapitulatif général puis une feuille par agence,
 * totaux en formules, mise en page A4 paysage centrée, logo en tête et pied de page Allo Assistance.
 */
export async function writeEtatsWorkbook(spec: EtatsWorkbookSpec): Promise<Uint8Array> {
  const ExcelRuntime = (await import("exceljs")).default;
  const wb = new ExcelRuntime.Workbook();
  const { taux, agencies } = spec;
  const pc = `${Number((taux * 100).toFixed(2))} %`;
  const logo = spec.logo;
  const footer = spec.footer;
  const hasLogo = Boolean(logo && footer);
  const marginSide = 1.2;
  const idLogo = logo && footer ? wb.addImage({ buffer: Buffer.from(logo.data) as unknown as ExcelJS.Buffer, extension: "png" }) : -1;
  const idFooter = logo && footer ? wb.addImage({ buffer: Buffer.from(footer.data) as unknown as ExcelJS.Buffer, extension: "png" }) : -1;

  function pageSetup(ws: ExcelJS.Worksheet, widths: number[], heights: number[], headRow: number, lastRow: number, lastCol: number): void {
    const zoneW = widths.reduce((sum, w) => sum + etatsPts(w), 0);
    const zoneH = heights.slice(hasLogo ? 0 : 2, lastRow).reduce((sum, h) => sum + h, 0);
    const fitW = Math.min(1, ((29.7 - 2 * marginSide) * ETATS_CM) / zoneW);
    const fitH = ((21 - spec.marginTop - spec.marginBottom) * ETATS_CM) / zoneH;
    const onePage = Math.min(fitW, fitH) >= 0.65;
    ws.pageSetup = {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: onePage ? 1 : 0,
      horizontalCentered: true,
      margins: { left: marginSide / 2.54, right: marginSide / 2.54, top: spec.marginTop / 2.54, bottom: spec.marginBottom / 2.54, header: 0, footer: 0 },
      printArea: `B${hasLogo ? 1 : 3}:${etatsCol(lastCol)}${lastRow}`,
      printTitlesRow: `${headRow}:${headRow}`,
    };
  }

  function decorate(ws: ExcelJS.Worksheet, widths: number[], footerRow: number): void {
    if (!logo || !footer) return;
    ws.addImage(idLogo, { tl: { col: 1.05, row: 0.08 }, ext: { width: 80 * logo.ratio, height: 80 } });
    const totalW = widths.slice(1).reduce((sum, w) => sum + etatsPx(w), 0);
    const imageW = Math.min(520, totalW);
    const imageH = imageW / footer.ratio;
    let x = (totalW - imageW) / 2;
    let col = 1;
    while (col < widths.length - 1 && x > etatsPx(widths[col] ?? 0)) {
      x -= etatsPx(widths[col] ?? 0);
      col += 1;
    }
    ws.addImage(idFooter, { tl: { col: col + x / etatsPx(widths[col] ?? 1), row: footerRow + 0.1 }, ext: { width: imageW, height: imageH } });
  }

  function titleRow(ws: ExcelJS.Worksheet, lastCol: number, text: string, widthPts: number): void {
    ws.mergeCells(3, 2, 3, lastCol);
    const cell = ws.getCell(3, 2);
    cell.value = text;
    cell.font = etatsFont(true, 18);
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    ws.getRow(3).height = widthPts < 520 ? 56 : 36;
  }

  function totalsBox(ws: ExcelJS.Worksheet, row: number, labelCol: number, valueCol: number, values: Array<[string, ExcelJS.CellValue]>): void {
    values.forEach(([label, value], k) => {
      const last = k === 2;
      const style: EtatsCellStyle = {
        font: etatsFont(true, last ? 13 : 12),
        border: last ? { top: ETATS_MED, bottom: ETATS_MED, left: ETATS_MED, right: ETATS_MED } : ETATS_BORDER,
        fill: last ? etatsFill("FFFFF2CC") : undefined,
      };
      const labelCell = ws.getCell(row + k, labelCol);
      labelCell.value = label;
      etatsStyle(labelCell, { ...style, alignment: { horizontal: "center", vertical: "middle" } });
      const valueCell = ws.getCell(row + k, valueCol);
      valueCell.value = value;
      etatsStyle(valueCell, { ...style, numFmt: "#,##0.00", alignment: { horizontal: "right", vertical: "middle", indent: 1 } });
    });
  }

  const ncol = spec.columns.length;
  const position = agencies.map((a) => ({ agency: a, last: etatsCol(1 + ncol), total: 5 + a.rows.length + 2 }));

  // Récapitulatif général
  const wr = wb.addWorksheet("RÉCAPITULATIF GÉNÉRAL", { views: [{ showGridLines: false }] });
  const longest = Math.max(...agencies.map((a) => a.name.length));
  const widthsR = [2, 7, Math.min(48, Math.max(30, longest * 1.15 + 5)), 18, 20, 20, 20];
  widthsR.forEach((w, i) => {
    wr.getColumn(i + 1).width = w;
  });
  const lastList = 5 + agencies.length;
  const rowTotal = lastList + 1;
  const heightsR = [hasLogo ? 66 : 36, 8, 36, 12, 32, ...agencies.map(() => 24), 30, 16, 26, 26, 26, ...(hasLogo ? [16, 22, 22] : [])];
  heightsR.forEach((h, i) => {
    wr.getRow(i + 1).height = h;
  });
  titleRow(wr, 7, spec.titreGeneral, widthsR.slice(1).reduce((sum, w) => sum + etatsPts(w), 0));
  ["N°", "Agence", "Nombre de factures", "TOTAL HT", `TVA ${pc}`, "TOTAL TTC"].forEach((h, i) => {
    const cell = wr.getCell(5, 2 + i);
    cell.value = h;
    etatsStyle(cell, { font: etatsFont(true), border: ETATS_BORDER, alignment: { horizontal: "center", vertical: "middle", wrapText: true }, fill: etatsFill("FFD9E1F2") });
  });
  let totalN = 0;
  let totalHt = 0;
  let totalTva = 0;
  let totalTtc = 0;
  position.forEach(({ agency, last, total }, i) => {
    const row = 6 + i;
    const q = `'${agency.sheet.replace(/'/g, "''")}'`;
    const n = agency.rows.length;
    const values: ExcelJS.CellValue[] = [
      i + 1,
      agency.name,
      { formula: `ROWS(${q}!$B$6:$B$${5 + n})`, result: n },
      { formula: `${q}!$${last}$${total}`, result: agency.ht },
      { formula: `${q}!$${last}$${total + 1}`, result: agency.tva },
      { formula: `${q}!$${last}$${total + 2}`, result: agency.ttc },
    ];
    values.forEach((value, j) => {
      const cell = wr.getCell(row, 2 + j);
      cell.value = value;
      etatsStyle(cell, {
        font: etatsFont(false),
        border: ETATS_BORDER,
        alignment: { horizontal: j === 1 ? "left" : j > 2 ? "right" : "center", vertical: "middle", indent: j === 1 || j > 2 ? 1 : 0 },
        numFmt: j > 2 ? "#,##0.00" : j === 2 ? "#,##0" : "General",
      });
    });
    totalN += n;
    totalHt += agency.ht;
    totalTva += agency.tva;
    totalTtc += agency.ttc;
  });
  const grand: ExcelJS.CellValue[] = [
    null,
    "TOTAL GÉNÉRAL",
    { formula: `SUM(D6:D${lastList})`, result: totalN },
    { formula: `SUM(E6:E${lastList})`, result: totalHt },
    { formula: `SUM(F6:F${lastList})`, result: totalTva },
    { formula: `SUM(G6:G${lastList})`, result: totalTtc },
  ];
  grand.forEach((value, j) => {
    const cell = wr.getCell(rowTotal, 2 + j);
    cell.value = value;
    etatsStyle(cell, {
      font: etatsFont(true, 12),
      border: { top: ETATS_MED, bottom: ETATS_MED, left: ETATS_THIN, right: ETATS_THIN },
      fill: etatsFill("FFFFD966"),
      alignment: { horizontal: j === 1 ? "left" : j > 2 ? "right" : "center", vertical: "middle", indent: j === 1 || j > 2 ? 1 : 0 },
      numFmt: j > 2 ? "#,##0.00" : "#,##0",
    });
  });
  totalsBox(wr, rowTotal + 2, 6, 7, [
    ["TOTAL HT", { formula: `E${rowTotal}`, result: totalHt }],
    [`TVA ${pc}`, { formula: `F${rowTotal}`, result: totalTva }],
    ["TOTAL TTC", { formula: `G${rowTotal}`, result: totalTtc }],
  ]);
  if (spec.who) {
    const cell = wr.getCell(rowTotal + 4, 2);
    cell.value = spec.who;
    cell.font = { name: "Arial", size: 9, italic: true };
  }
  pageSetup(wr, widthsR.slice(1), heightsR, 5, rowTotal + 4 + (hasLogo ? 3 : 0), 7);
  decorate(wr, widthsR, rowTotal + 5);

  // Une feuille par agence
  for (const agency of agencies) {
    const ws = wb.addWorksheet(agency.sheet, { views: [{ showGridLines: false }] });
    const n = agency.rows.length;
    const lastRow = 5 + n;
    const rowTa = lastRow + 2;
    const lastCol = 1 + ncol;
    const textLength = (j: number): number => {
      const lengths = agency.rows.map((row) => (j === spec.htIndex ? (row.amount !== null ? row.amount.toLocaleString("fr-FR", { minimumFractionDigits: 2 }).length : String(row.cells[j] ?? "").length) : String(row.cells[j] ?? "").length));
      return Math.max((spec.columns[j] ?? "").length * 1.2, ...lengths);
    };
    const widths = [2, ...spec.columns.map((_, j) => Math.min(48, Math.max(11, textLength(j) * 1.1 + 5)))];
    widths[ncol - 1] = Math.max(widths[ncol - 1] ?? 0, 16);
    widths[ncol] = Math.max(widths[ncol] ?? 0, 18);
    widths.forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });
    const totalW = widths.slice(1).reduce((sum, w) => sum + etatsPts(w), 0);
    const heights = [hasLogo ? 66 : 36, 8, 36, 12, 32, ...agency.rows.map(() => 24), 24, 26, 26, 26, ...(hasLogo ? [16, 22, 22] : [])];
    heights.forEach((h, i) => {
      ws.getRow(i + 1).height = h;
    });
    titleRow(ws, lastCol, spec.titre, totalW);
    spec.columns.forEach((name, j) => {
      const cell = ws.getCell(5, 2 + j);
      cell.value = name;
      etatsStyle(cell, { font: etatsFont(true), border: ETATS_BORDER, alignment: { horizontal: "center", vertical: "middle", wrapText: true }, fill: etatsFill("FFD9E1F2") });
    });
    agency.rows.forEach((row, i) => {
      spec.columns.forEach((_, j) => {
        const cell = ws.getCell(6 + i, 2 + j);
        const style: EtatsCellStyle = { font: etatsFont(false), border: ETATS_BORDER, alignment: { horizontal: "center", vertical: "middle" } };
        let value: string | number | null = row.cells[j] ?? null;
        if (j === spec.htIndex) {
          if (row.amount !== null) value = row.amount;
          else style.fill = etatsFill("FFFFC7CE");
          style.numFmt = "#,##0.00";
          style.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
        }
        cell.value = value === "" ? null : value;
        etatsStyle(cell, style);
      });
    });
    const col = etatsCol(lastCol);
    totalsBox(ws, rowTa, lastCol - 1, lastCol, [
      ["TOTAL HT", { formula: `SUM(${col}6:${col}${lastRow})`, result: agency.ht }],
      [`TVA ${pc}`, { formula: `ROUND(${col}${rowTa}*${taux},2)`, result: agency.tva }],
      ["TOTAL TTC", { formula: `${col}${rowTa}+${col}${rowTa + 1}`, result: agency.ttc }],
    ]);
    if (spec.who) {
      const cell = ws.getCell(rowTa + 2, 2);
      cell.value = spec.who;
      cell.font = { name: "Arial", size: 9, italic: true };
    }
    pageSetup(ws, widths.slice(1), heights, 5, rowTa + 2 + (hasLogo ? 3 : 0), lastCol);
    decorate(ws, widths, rowTa + 3);
  }

  // Un seul état : on retire les autres feuilles ; le récapitulatif garde ses valeurs (plus de formules vers d'autres feuilles).
  if (spec.only !== null) {
    const keep = spec.only < 0 ? "RÉCAPITULATIF GÉNÉRAL" : (agencies[spec.only]?.sheet ?? "RÉCAPITULATIF GÉNÉRAL");
    if (spec.only < 0) {
      wr.eachRow((row) =>
        row.eachCell((cell) => {
          const value = cell.value;
          if (value && typeof value === "object" && "formula" in value) cell.value = (value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue;
        }),
      );
    }
    for (const sheet of [...wb.worksheets]) if (sheet.name !== keep) wb.removeWorksheet(sheet.id);
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/**
 * Lit un CSV en texte brut (séparateur « ; » ou « , » détecté, guillemets gérés), sans interpréter les nombres :
 * « 1000,50 » reste du texte, à l'appelant de le convertir. UTF-8, à défaut Windows-1252.
 */
export function readCsvRows(bytes: Uint8Array): string[][] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  const firstLine = text.split("\n", 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Tableau à écrire par {@link writeTableWorkbook} : une ligne d'en-têtes puis des lignes de données. */
export interface TableSheet {
  name: string;
  header: string[];
  rows: Array<Array<string | number | null>>;
  /** Largeur des colonnes en caractères (sinon ajustée au contenu). */
  widths?: number[];
  /** Colonnes (à partir de 0) affichées avec deux décimales. */
  amountCols?: number[];
  /** Libellé d'une ligne de total (sous une ligne vide) et colonnes sommées. */
  totalLabel?: string;
  sumCols?: number[];
}

/**
 * Écrit un classeur de tableaux « bien filtrés » : filtre automatique, première ligne figée et en gras, colonnes ajustées,
 * aucune couleur (impression noir et blanc), A4 paysage sur une page de large, en-têtes répétés à l'impression.
 */
export async function writeTableWorkbook(sheets: TableSheet[]): Promise<Uint8Array> {
  const ExcelRuntime = (await import("exceljs")).default;
  const wb = new ExcelRuntime.Workbook();
  const used = new Set<string>();
  for (const sheet of sheets) {
    let name = sheet.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Feuille";
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 28)}_${used.size}`;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1, showGridLines: true }] });
    const count = sheet.header.length;
    const widths = sheet.header.map((h, c) => sheet.widths?.[c] ?? Math.min(60, Math.max(8, h.length + 2, ...sheet.rows.slice(0, 500).map((r) => String(r[c] ?? "").length + 2))));
    widths.forEach((w, c) => {
      ws.getColumn(c + 1).width = w;
    });
    const head = ws.addRow(sheet.header);
    head.font = { bold: true, color: { argb: "FF000000" } };
    head.alignment = { vertical: "middle", wrapText: true };
    head.eachCell((cell) => {
      cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
    });
    for (const row of sheet.rows) ws.addRow(row);
    for (const c of sheet.amountCols ?? []) ws.getColumn(c + 1).numFmt = "#,##0.00";
    const last = sheet.rows.length + 1;
    if (sheet.totalLabel && sheet.sumCols?.length) {
      const out = ws.getRow(last + 2);
      out.getCell(1).value = sheet.totalLabel;
      for (const c of sheet.sumCols) {
        const letter = ws.getColumn(c + 1).letter;
        out.getCell(c + 1).value = { formula: `SUM(${letter}2:${letter}${last})`, result: sheet.rows.reduce((a, r) => a + (typeof r[c] === "number" ? (r[c] as number) : 0), 0) };
      }
      out.font = { bold: true };
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, last), column: count } };
    ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" };
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

/** Montants d'une case du tableau de paiement. */
export interface PaymentCellSpec {
  billed: number;
  paid: number;
  due: number;
}

/** Ligne (succursale) du classeur d'analyse du tableau de paiement. */
export interface PaymentRowSpec {
  label: string;
  /** Douze mois, de janvier à décembre. */
  months: PaymentCellSpec[];
  /** Factures de l'année hors avance mensuelle. */
  other: PaymentCellSpec;
  /** Nombre de factures en attente. */
  pending: number;
  /** Plus ancien mois non réglé (texte), vide si rien n'est dû. */
  oldestUnpaid: string;
}

/** Facture du détail du classeur d'analyse. */
export interface PaymentInvoiceSpec {
  branch: string;
  month: string;
  nature: string;
  numero: string;
  libelle: string;
  montant: number;
  paid: number;
  dateFacture: Date | null;
  dateOperation: Date | null;
  /** Ancienneté en jours d'une facture non réglée, `null` sinon. */
  ageDays: number | null;
}

/** Contenu du classeur d'analyse du tableau de paiement CAAT / CAAR. */
export interface PaymentWorkbookSpec {
  client: string;
  year: number;
  /** Date d'édition, au format « jj/mm/aaaa ». */
  generatedOn: string;
  /** Nom du compte connecté qui a lancé l'export (« Établi par … »). */
  signedBy?: string;
  monthLabels: string[];
  rows: PaymentRowSpec[];
  invoices: PaymentInvoiceSpec[];
}

const PA_VIOLET = "FF6B1E80";
const PA_ORANGE = "FFEB730A";
const PA_TINT = "FFF3EAF6";
const PA_RED = "FFC81414";
const PA_REDFILL = "FFFDE9E9";
const PA_GREY = "FFD9D9D9";
const PA_MONEY = "#,##0.00;-#,##0.00;\"-\"";
const PA_BORDER: Partial<ExcelJS.Borders> = { top: { style: "thin", color: { argb: PA_GREY } }, left: { style: "thin", color: { argb: PA_GREY } }, bottom: { style: "thin", color: { argb: PA_GREY } }, right: { style: "thin", color: { argb: PA_GREY } } };

/**
 * Écrit le classeur d'analyse du tableau de paiement : synthèse chiffrée par succursale, trois grilles mois par mois
 * (reste à encaisser, facturé, encaissé) avec mise en couleur des mois non réglés, et le détail des factures filtrable.
 * Les totaux sont des formules Excel ; les valeurs sont déjà calculées pour l'ouverture dans un lecteur sans calcul.
 */
export async function writePaymentWorkbook(spec: PaymentWorkbookSpec): Promise<Uint8Array> {
  const ExcelRuntime = (await import("exceljs")).default;
  const wb = new ExcelRuntime.Workbook();
  const title = `Tableau de paiement ${spec.client} ${spec.year}`;
  // Auteur du fichier : le compte connecté (jamais un nom d'outil).
  wb.creator = spec.signedBy || "Allo Assistance";
  wb.lastModifiedBy = spec.signedBy || "Allo Assistance";
  wb.title = title;
  const by = spec.signedBy ? ` par ${spec.signedBy}` : "";
  const banner = (ws: ExcelJS.Worksheet, subtitle: string, lastCol: number): void => {
    ws.mergeCells(1, 1, 1, lastCol);
    const t = ws.getCell(1, 1);
    t.value = title;
    t.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
    t.fill = etatsFill(PA_VIOLET);
    t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 30;
    ws.mergeCells(2, 1, 2, lastCol);
    const s = ws.getCell(2, 1);
    s.value = subtitle;
    s.font = { italic: true, size: 10, color: { argb: "FF595959" } };
    s.alignment = { indent: 1 };
    for (let c = 1; c <= lastCol; c += 1) ws.getCell(3, c).border = { bottom: { style: "medium", color: { argb: PA_ORANGE } } };
  };
  const head = (row: ExcelJS.Row, from = 1): void => {
    row.height = 28;
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      if (col < from) return;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = etatsFill(PA_VIOLET);
      cell.alignment = { vertical: "middle", horizontal: col === from ? "left" : "center", wrapText: true };
      cell.border = PA_BORDER;
    });
  };
  const sum = (pick: (c: PaymentCellSpec) => number, row: PaymentRowSpec): number => round2cents(row.months.reduce((total, c) => total + pick(c), 0) + pick(row.other));
  const round2cents = (v: number): number => Math.round(v * 100) / 100;
  const totalOf = (pick: (c: PaymentCellSpec) => number): number => round2cents(spec.rows.reduce((total, row) => total + sum(pick, row), 0));

  // 1. Synthèse.
  const ws1 = wb.addWorksheet("Synthèse", { views: [{ showGridLines: false }] });
  [30, 18, 18, 20, 16, 16, 24, 16].forEach((w, i) => {
    ws1.getColumn(i + 1).width = w;
  });
  banner(ws1, `Allo Assistance · édité le ${spec.generatedOn}${by} · montants en DA`, 8);
  const billed = totalOf((c) => c.billed);
  const paid = totalOf((c) => c.paid);
  const due = totalOf((c) => c.due);
  const firstRow = 10;
  const lastRow = firstRow + spec.rows.length - 1;
  const totalRow = lastRow + 1;
  const cards: Array<[string, number, number, string, string]> = [
    ["Facturé", 1, billed, `SUM(B${firstRow}:B${lastRow})`, "#,##0.00"],
    ["Encaissé", 3, paid, `SUM(C${firstRow}:C${lastRow})`, "#,##0.00"],
    ["Reste à encaisser", 5, due, `SUM(D${firstRow}:D${lastRow})`, "#,##0.00"],
    ["Taux d'encaissement", 7, billed > 0 ? paid / billed : 0, `IF(B${totalRow}=0,0,C${totalRow}/B${totalRow})`, "0.0%"],
  ];
  for (const [label, col, value, formula, fmt] of cards) {
    ws1.mergeCells(5, col, 5, col + 1);
    ws1.mergeCells(6, col, 6, col + 1);
    const l = ws1.getCell(5, col);
    l.value = label;
    l.font = { bold: true, size: 10, color: { argb: PA_VIOLET } };
    const v = ws1.getCell(6, col);
    v.value = { formula, result: value };
    v.numFmt = fmt;
    v.font = { bold: true, size: 16, color: { argb: label === "Reste à encaisser" ? PA_RED : "FF000000" } };
    v.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    l.alignment = { indent: 1 };
    for (const r of [5, 6]) for (const c of [col, col + 1]) ws1.getCell(r, c).fill = etatsFill(PA_TINT);
    ws1.getCell(5, col).border = { left: { style: "thick", color: { argb: PA_ORANGE } } };
    ws1.getCell(6, col).border = { left: { style: "thick", color: { argb: PA_ORANGE } } };
  }
  ws1.getRow(6).height = 30;
  ws1.getCell(8, 1).value = "Situation par succursale";
  ws1.getCell(8, 1).font = { bold: true, size: 12, color: { argb: PA_VIOLET } };
  const h1 = ws1.getRow(9);
  h1.values = ["Succursale", "Facturé", "Encaissé", "Reste à encaisser", "Taux encaissé", "Factures en attente", "Plus ancien mois impayé", "Part du reste"];
  head(h1);
  spec.rows.forEach((row, i) => {
    const r = firstRow + i;
    const rb = sum((c) => c.billed, row);
    const rp = sum((c) => c.paid, row);
    const rd = sum((c) => c.due, row);
    const cells = ws1.getRow(r);
    cells.getCell(1).value = row.label;
    cells.getCell(2).value = rb;
    cells.getCell(3).value = rp;
    cells.getCell(4).value = rd;
    cells.getCell(5).value = { formula: `IF(B${r}=0,0,C${r}/B${r})`, result: rb > 0 ? rp / rb : 0 };
    cells.getCell(6).value = row.pending;
    cells.getCell(7).value = row.oldestUnpaid || "-";
    cells.getCell(8).value = { formula: `IF($D$${totalRow}=0,0,D${r}/$D$${totalRow})`, result: due > 0 ? rd / due : 0 };
    for (let c = 1; c <= 8; c += 1) cells.getCell(c).border = PA_BORDER;
    cells.getCell(1).font = { bold: true };
    for (const c of [2, 3, 4]) cells.getCell(c).numFmt = PA_MONEY;
    cells.getCell(5).numFmt = "0.0%";
    cells.getCell(8).numFmt = "0.0%";
    cells.getCell(7).alignment = { horizontal: "center" };
    cells.getCell(6).alignment = { horizontal: "center" };
  });
  const tot = ws1.getRow(totalRow);
  tot.getCell(1).value = "TOTAL";
  for (const [c, letter, value] of [[2, "B", billed], [3, "C", paid], [4, "D", due]] as const) tot.getCell(c).value = { formula: `SUM(${letter}${firstRow}:${letter}${lastRow})`, result: value };
  tot.getCell(5).value = { formula: `IF(B${totalRow}=0,0,C${totalRow}/B${totalRow})`, result: billed > 0 ? paid / billed : 0 };
  tot.getCell(6).value = { formula: `SUM(F${firstRow}:F${lastRow})`, result: spec.rows.reduce((t, r) => t + r.pending, 0) };
  for (let c = 1; c <= 8; c += 1) {
    const cell = tot.getCell(c);
    cell.font = { bold: true };
    cell.fill = etatsFill(PA_TINT);
    cell.border = { top: { style: "medium", color: { argb: PA_VIOLET } }, bottom: { style: "thin", color: { argb: PA_VIOLET } } };
  }
  for (const c of [2, 3, 4]) tot.getCell(c).numFmt = PA_MONEY;
  tot.getCell(5).numFmt = "0.0%";
  tot.getCell(6).alignment = { horizontal: "center" };
  if (spec.rows.length > 0) {
    ws1.addConditionalFormatting({ ref: `D${firstRow}:D${lastRow}`, rules: [{ type: "cellIs", operator: "greaterThan", formulae: [0], priority: 1, style: { font: { bold: true, color: { argb: PA_RED } } } }] });
    ws1.addConditionalFormatting({ ref: `E${firstRow}:E${lastRow}`, rules: [{ type: "dataBar", priority: 2, color: { argb: PA_VIOLET }, gradient: false, cfvo: [{ type: "num", value: 0 }, { type: "num", value: 1 }] } as ExcelJS.DataBarRuleType] });
    ws1.addConditionalFormatting({ ref: `H${firstRow}:H${lastRow}`, rules: [{ type: "dataBar", priority: 3, color: { argb: PA_ORANGE }, gradient: false, cfvo: [{ type: "num", value: 0 }, { type: "num", value: 1 }] } as ExcelJS.DataBarRuleType] });
  }
  ws1.getCell(totalRow + 2, 1).value = "Lecture : en rouge, les sommes encore dues. Les grilles mois par mois sont dans les onglets suivants ; le détail des factures est filtrable dans l'onglet « Détail factures ».";
  ws1.getCell(totalRow + 2, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
  if (spec.signedBy) {
    ws1.getCell(totalRow + 4, 1).value = `Établi par ${spec.signedBy}, le ${spec.generatedOn}`;
    ws1.getCell(totalRow + 4, 1).font = { bold: true, size: 10 };
  }
  ws1.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // 2-4. Grilles mois par mois.
  const grid = (name: string, caption: string, pick: (c: PaymentCellSpec) => number, redWhenPositive: boolean): void => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", xSplit: 1, ySplit: 5, showGridLines: false }] });
    const cols = 1 + 12 + 2;
    ws.getColumn(1).width = 28;
    for (let c = 2; c <= 13; c += 1) ws.getColumn(c).width = 15;
    ws.getColumn(14).width = 18;
    ws.getColumn(15).width = 18;
    banner(ws, `${caption} · Allo Assistance · édité le ${spec.generatedOn}${by} · montants en DA`, cols);
    const h = ws.getRow(5);
    h.values = ["Succursale", ...spec.monthLabels, "Hors mois", "Total"];
    head(h);
    spec.rows.forEach((row, i) => {
      const r = 6 + i;
      const rr = ws.getRow(r);
      rr.getCell(1).value = row.label;
      rr.getCell(1).font = { bold: true };
      row.months.forEach((c, m) => {
        rr.getCell(2 + m).value = round2cents(pick(c));
      });
      rr.getCell(14).value = round2cents(pick(row.other));
      rr.getCell(15).value = { formula: `SUM(B${r}:N${r})`, result: sum(pick, row) };
      for (let c = 1; c <= cols; c += 1) {
        rr.getCell(c).border = PA_BORDER;
        if (c > 1) rr.getCell(c).numFmt = PA_MONEY;
      }
      rr.getCell(15).font = { bold: true };
    });
    const endRow = 5 + spec.rows.length;
    const t = ws.getRow(endRow + 1);
    t.getCell(1).value = "TOTAL";
    for (let c = 2; c <= 15; c += 1) {
      const letter = ws.getColumn(c).letter;
      const result = c === 15 ? totalOf(pick) : round2cents(spec.rows.reduce((total, row) => total + (c === 14 ? pick(row.other) : pick(row.months[c - 2] ?? { billed: 0, paid: 0, due: 0 })), 0));
      t.getCell(c).value = { formula: `SUM(${letter}6:${letter}${endRow})`, result };
      t.getCell(c).numFmt = PA_MONEY;
    }
    for (let c = 1; c <= cols; c += 1) {
      const cell = t.getCell(c);
      cell.font = { bold: true };
      cell.fill = etatsFill(PA_TINT);
      cell.border = { top: { style: "medium", color: { argb: PA_VIOLET } }, bottom: { style: "thin", color: { argb: PA_VIOLET } } };
    }
    if (spec.rows.length > 0 && redWhenPositive) {
      ws.addConditionalFormatting({ ref: `B6:N${endRow}`, rules: [{ type: "cellIs", operator: "greaterThan", formulae: [0], priority: 1, style: { font: { bold: true, color: { argb: PA_RED } }, fill: { type: "pattern", pattern: "solid", bgColor: { argb: PA_REDFILL } } } }] });
    }
    ws.getCell(endRow + 3, 1).value = redWhenPositive ? "Case rouge : mois non réglé (reste à encaisser). « - » : rien à payer ou aucune facture." : "« - » : aucune facture ce mois-là.";
    ws.getCell(endRow + 3, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
    ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  };
  grid("Reste à encaisser", `${title} · reste à encaisser par mois`, (c) => c.due, true);
  grid("Facturé", `${title} · montants facturés par mois`, (c) => c.billed, false);
  grid("Encaissé", `${title} · montants encaissés par mois`, (c) => c.paid, false);

  // 5. Détail des factures (tableau Excel filtrable).
  const ws5 = wb.addWorksheet("Détail factures", { views: [{ state: "frozen", ySplit: 4, showGridLines: false }] });
  banner(ws5, `Toutes les factures du tableau · filtrez sur « État » ou « Succursale » · édité le ${spec.generatedOn}${by}`, 12);
  const widths = [26, 14, 24, 18, 52, 17, 17, 17, 14, 14, 13, 12];
  widths.forEach((w, i) => {
    ws5.getColumn(i + 1).width = w;
  });
  const body = spec.invoices.map((inv) => [inv.branch, inv.month, inv.nature, inv.numero, inv.libelle, inv.montant, inv.paid, round2cents(inv.montant - inv.paid), inv.dateFacture, inv.dateOperation, inv.ageDays, inv.montant - inv.paid > 0.005 ? "En attente" : "Réglée"]);
  ws5.addTable({
    name: "DetailFactures",
    ref: "A4",
    headerRow: true,
    totalsRow: false,
    style: { theme: "TableStyleMedium10", showRowStripes: true },
    columns: ["Succursale", "Mois", "Nature", "N° facture", "Libellé", "Montant", "Encaissé", "Reste", "Date facture", "Date règlement", "Ancienneté (j)", "État"].map((name) => ({ name, filterButton: true })),
    rows: body.length > 0 ? body : [["", "", "", "", "", 0, 0, 0, null, null, null, ""]],
  });
  head(ws5.getRow(4));
  const lastDetail = 4 + Math.max(1, body.length);
  for (let r = 5; r <= lastDetail; r += 1) {
    for (const c of [6, 7, 8]) ws5.getCell(r, c).numFmt = PA_MONEY;
    for (const c of [9, 10]) ws5.getCell(r, c).numFmt = "dd/mm/yyyy";
    const montant = Number(ws5.getCell(r, 6).value ?? 0);
    const encaisse = Number(ws5.getCell(r, 7).value ?? 0);
    ws5.getCell(r, 8).value = { formula: `F${r}-G${r}`, result: round2cents(montant - encaisse) };
    ws5.getCell(r, 5).alignment = { wrapText: true, vertical: "top" };
  }
  ws5.addConditionalFormatting({ ref: `L5:L${lastDetail}`, rules: [{ type: "cellIs", operator: "equal", formulae: ['"En attente"'], priority: 1, style: { font: { bold: true, color: { argb: PA_RED } } } }] });
  ws5.addConditionalFormatting({ ref: `H5:H${lastDetail}`, rules: [{ type: "cellIs", operator: "greaterThan", formulae: [0], priority: 2, style: { font: { bold: true, color: { argb: PA_RED } } } }] });
  ws5.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

/** Facture d'une section du fichier partenaire. */
export interface PartnerInvoiceSpec {
  numero: string;
  libelle: string;
  periode: string;
  date: Date | null;
  amount: number;
}

/** Section d'activité (Assistance, BDG…) du fichier partenaire : factures groupées par succursale. */
export interface PartnerSectionSpec {
  title: string;
  branches: Array<{ label: string; invoices: PartnerInvoiceSpec[]; amount: number }>;
  count: number;
  amount: number;
}

/** Contenu du fichier « paiements en attente » destiné à la direction financière d'un partenaire. */
export interface PartnerWorkbookSpec {
  partner: string;
  /** Date de situation, déjà mise en forme (« 30/11/2026 »). */
  asOf: string;
  signedBy: string;
  /** Cartes de synthèse : libellé et montant (DA) ou nombre. */
  cards: Array<{ label: string; value: number; money: boolean }>;
  /** Tableau de situation par succursale (première ligne = en-têtes, dernière = total). */
  summary: Array<Array<string | number>>;
  sections: PartnerSectionSpec[];
  count: number;
  amount: number;
  /** Factures déjà réglées (état envoyé à la DFC) ; absent : feuille non écrite. */
  settled?: PartnerSettledSpec;
}

/** Facture réglée du fichier partenaire. */
export interface PartnerSettledInvoiceSpec extends PartnerInvoiceSpec {
  paidOn: Date | null;
  mode: string;
  reference: string;
}

/** Factures réglées d'un partenaire, groupées par succursale. */
export interface PartnerSettledSpec {
  count: number;
  amount: number;
  branches: Array<{ label: string; invoices: PartnerSettledInvoiceSpec[]; amount: number }>;
}

/**
 * Écrit le fichier des paiements en attente d'un partenaire : feuille « Situation » (cartes et tableau par succursale)
 * et feuille « Détail des factures » (une section par activité, sous-totaux par succursale). Mise en page A4 paysage,
 * en-têtes répétés, numérotation des pages, signature du compte connecté dans le fichier et en pied de feuille.
 */
export async function writePartnerWorkbook(spec: PartnerWorkbookSpec): Promise<Uint8Array> {
  const ExcelRuntime = (await import("exceljs")).default;
  const wb = new ExcelRuntime.Workbook();
  const title = `État des règlements — ${spec.partner}`;
  wb.creator = spec.signedBy || "Allo Assistance";
  wb.lastModifiedBy = spec.signedBy || "Allo Assistance";
  wb.title = title;
  const footer = `&L&8EURL ALLO ASSISTANCE — ${spec.partner}&C&8Établi par ${spec.signedBy.replace(/&/g, "&&")}&R&8Page &P / &N`;
  const banner = (ws: ExcelJS.Worksheet, lastCol: number, subtitle: string): void => {
    ws.mergeCells(1, 1, 1, lastCol);
    const t = ws.getCell(1, 1);
    t.value = title;
    t.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
    t.fill = etatsFill(PA_VIOLET);
    t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 32;
    ws.mergeCells(2, 1, 2, lastCol);
    const s = ws.getCell(2, 1);
    s.value = subtitle;
    s.font = { italic: true, size: 10, color: { argb: "FF595959" } };
    s.alignment = { indent: 1 };
    for (let c = 1; c <= lastCol; c += 1) ws.getCell(3, c).border = { bottom: { style: "medium", color: { argb: PA_ORANGE } } };
  };
  const headRow = (row: ExcelJS.Row, rightFrom: number): void => {
    row.height = 26;
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = etatsFill(PA_VIOLET);
      cell.alignment = { vertical: "middle", horizontal: col >= rightFrom ? "right" : "left", wrapText: true, indent: 1 };
      cell.border = PA_BORDER;
    });
  };
  const subtitle = `Situation au ${spec.asOf} · établi par ${spec.signedBy} · montants en DA`;

  // 1. Situation.
  const ws1 = wb.addWorksheet("Situation", { views: [{ showGridLines: false }] });
  const cols = spec.summary[0]?.length ?? 3;
  ws1.getColumn(1).width = 34;
  for (let c = 2; c <= cols; c += 1) ws1.getColumn(c).width = 20;
  banner(ws1, Math.max(cols, 6), subtitle);
  spec.cards.slice(0, 3).forEach((card, i) => {
    const col = 1 + i * 2;
    ws1.mergeCells(5, col, 5, col + 1);
    ws1.mergeCells(6, col, 6, col + 1);
    const l = ws1.getCell(5, col);
    l.value = card.label;
    l.font = { bold: true, size: 10, color: { argb: PA_VIOLET } };
    l.alignment = { indent: 1 };
    const v = ws1.getCell(6, col);
    v.value = card.value;
    v.numFmt = card.money ? "#,##0.00" : "0";
    v.font = { bold: true, size: 16 };
    v.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    for (const r of [5, 6]) for (const c of [col, col + 1]) ws1.getCell(r, c).fill = etatsFill(PA_TINT);
    ws1.getCell(5, col).border = { left: { style: "thick", color: { argb: PA_ORANGE } } };
    ws1.getCell(6, col).border = { left: { style: "thick", color: { argb: PA_ORANGE } } };
  });
  ws1.getRow(6).height = 30;
  ws1.getCell(8, 1).value = "Situation par succursale";
  ws1.getCell(8, 1).font = { bold: true, size: 12, color: { argb: PA_VIOLET } };
  spec.summary.forEach((line, i) => {
    const row = ws1.getRow(9 + i);
    line.forEach((value, c) => {
      row.getCell(c + 1).value = value;
    });
    if (i === 0) {
      headRow(row, 2);
      return;
    }
    const total = i === spec.summary.length - 1;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > line.length) return;
      cell.border = PA_BORDER;
      cell.alignment = { horizontal: col === 1 ? "left" : "right", indent: 1 };
      if (col > 1 && col % 2 === 1 && (spec.summary[0]?.[col - 1] ?? "") !== "") cell.numFmt = "#,##0.00";
      if (total) {
        cell.font = { bold: true };
        cell.fill = etatsFill(PA_TINT);
      }
    });
  });
  let after = 9 + spec.summary.length + 1;
  if (spec.settled) {
    ws1.getCell(after, 1).value = "Récapitulatif : réglé et en attente";
    ws1.getCell(after, 1).font = { bold: true, size: 12, color: { argb: PA_VIOLET } };
    const recapHead = ws1.getRow(after + 1);
    recapHead.values = ["État", "Factures", "Montant (DA)"];
    headRow(recapHead, 2);
    const recap: Array<[string, number, number, boolean]> = [
      ["Réglé", spec.settled.count, spec.settled.amount, false],
      ["En attente de règlement", spec.count, spec.amount, false],
      ["TOTAL FACTURÉ", spec.settled.count + spec.count, Math.round((spec.settled.amount + spec.amount) * 100) / 100, true],
    ];
    recap.forEach(([label, nb, amount, bold], index) => {
      const row = ws1.getRow(after + 2 + index);
      row.values = [label, nb, amount];
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        cell.border = PA_BORDER;
        cell.alignment = { horizontal: col === 1 ? "left" : "right", indent: 1 };
        if (bold) {
          cell.font = { bold: true };
          cell.fill = etatsFill(PA_TINT);
        }
      });
      row.getCell(3).numFmt = "#,##0.00";
    });
    after += 6;
  }
  ws1.getCell(after, 1).value = `Établi par ${spec.signedBy}, le ${spec.asOf}`;
  ws1.getCell(after, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
  ws1.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.7, header: 0.3, footer: 0.3 } };
  ws1.headerFooter = { oddFooter: footer };

  // 2. Détail.
  const ws2 = wb.addWorksheet("Détail des factures", { views: [{ state: "frozen", ySplit: 3, showGridLines: false }] });
  [28, 24, 56, 18, 14, 20].forEach((w, i) => {
    ws2.getColumn(i + 1).width = w;
  });
  banner(ws2, 6, subtitle);
  let r = 5;
  for (const section of spec.sections) {
    ws2.mergeCells(r, 1, r, 6);
    const band = ws2.getCell(r, 1);
    band.value = section.title.toUpperCase();
    band.font = { bold: true, size: 12, color: { argb: PA_VIOLET } };
    band.fill = etatsFill(PA_TINT);
    band.border = { left: { style: "thick", color: { argb: PA_ORANGE } } };
    band.alignment = { indent: 1, vertical: "middle" };
    ws2.getRow(r).height = 22;
    r += 1;
    const head = ws2.getRow(r);
    head.values = ["Succursale", "N° facture", "Libellé", "Période", "Date de facture", "Montant (DA)"];
    headRow(head, 6);
    for (const c of [4, 5]) head.getCell(c).alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    r += 1;
    for (const branch of section.branches) {
      for (const invoice of branch.invoices) {
        const row = ws2.getRow(r);
        row.values = [branch.label, invoice.numero, invoice.libelle, invoice.periode, invoice.date, invoice.amount];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          cell.border = PA_BORDER;
          cell.alignment = { vertical: "middle", horizontal: col === 6 ? "right" : col >= 4 ? "center" : "left", indent: col === 6 ? 1 : 0, wrapText: col === 3 };
        });
        row.getCell(5).numFmt = "dd/mm/yyyy";
        row.getCell(6).numFmt = "#,##0.00";
        r += 1;
      }
      const sub = ws2.getRow(r);
      sub.values = [`Sous-total ${branch.label}`, `${branch.invoices.length} facture(s)`, "", "", "", branch.amount];
      sub.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { bold: true };
        cell.fill = etatsFill("FFF7F7F7");
        cell.border = PA_BORDER;
      });
      sub.getCell(6).numFmt = "#,##0.00";
      sub.getCell(6).alignment = { horizontal: "right", indent: 1 };
      r += 1;
    }
    const total = ws2.getRow(r);
    total.values = [`TOTAL ${section.title.toUpperCase()}`, `${section.count} facture(s)`, "", "", "", section.amount];
    total.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = etatsFill(PA_VIOLET);
    });
    total.getCell(6).numFmt = "#,##0.00";
    total.getCell(6).alignment = { horizontal: "right", indent: 1 };
    total.height = 22;
    r += 2;
  }
  const grand = ws2.getRow(r);
  grand.values = ["TOTAL GÉNÉRAL", `${spec.count} facture(s)`, "", "", "", spec.amount];
  grand.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true, size: 12 };
    cell.fill = etatsFill(PA_TINT);
    cell.border = { top: { style: "medium", color: { argb: PA_ORANGE } }, bottom: { style: "medium", color: { argb: PA_ORANGE } } };
  });
  grand.getCell(6).numFmt = "#,##0.00";
  grand.getCell(6).alignment = { horizontal: "right", indent: 1 };
  grand.height = 26;
  ws2.getCell(r + 2, 1).value = `Établi par ${spec.signedBy}, le ${spec.asOf}`;
  ws2.getCell(r + 2, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
  ws2.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:3", margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.7, header: 0.3, footer: 0.3 } };
  ws2.headerFooter = { oddFooter: footer };
  if (spec.settled) {
    const ws3 = wb.addWorksheet("Factures réglées", { views: [{ state: "frozen", ySplit: 3, showGridLines: false }] });
    [26, 22, 44, 16, 14, 14, 16, 20, 18].forEach((w, i) => {
      ws3.getColumn(i + 1).width = w;
    });
    banner(ws3, 9, subtitle);
    const head3 = ws3.getRow(5);
    head3.values = ["Succursale", "N° facture", "Libellé", "Période", "Date de facture", "Date de règlement", "Mode", "Référence du paiement", "Montant réglé (DA)"];
    headRow(head3, 9);
    for (const c of [4, 5, 6, 7]) head3.getCell(c).alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    let line = 6;
    for (const branch of spec.settled.branches) {
      for (const invoice of branch.invoices) {
        const row = ws3.getRow(line);
        row.values = [branch.label, invoice.numero, invoice.libelle, invoice.periode, invoice.date, invoice.paidOn, invoice.mode, invoice.reference, invoice.amount];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          cell.border = PA_BORDER;
          cell.alignment = { vertical: "middle", horizontal: col === 9 ? "right" : col >= 4 && col <= 7 ? "center" : "left", indent: col === 9 ? 1 : 0, wrapText: col === 3 || col === 8 };
        });
        row.getCell(5).numFmt = "dd/mm/yyyy";
        row.getCell(6).numFmt = "dd/mm/yyyy";
        row.getCell(9).numFmt = "#,##0.00";
        line += 1;
      }
      const sub = ws3.getRow(line);
      sub.values = [`Sous-total ${branch.label}`, `${branch.invoices.length} facture(s)`, "", "", "", "", "", "", branch.amount];
      sub.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { bold: true };
        cell.fill = etatsFill("FFF7F7F7");
        cell.border = PA_BORDER;
      });
      sub.getCell(9).numFmt = "#,##0.00";
      sub.getCell(9).alignment = { horizontal: "right", indent: 1 };
      line += 1;
    }
    const grand3 = ws3.getRow(line + 1);
    grand3.values = ["TOTAL RÉGLÉ", `${spec.settled.count} facture(s)`, "", "", "", "", "", "", spec.settled.amount];
    grand3.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, size: 12 };
      cell.fill = etatsFill(PA_TINT);
      cell.border = { top: { style: "medium", color: { argb: PA_ORANGE } }, bottom: { style: "medium", color: { argb: PA_ORANGE } } };
    });
    grand3.getCell(9).numFmt = "#,##0.00";
    grand3.getCell(9).alignment = { horizontal: "right", indent: 1 };
    grand3.height = 26;
    ws3.getCell(line + 3, 1).value = `Établi par ${spec.signedBy}, le ${spec.asOf}`;
    ws3.getCell(line + 3, 1).font = { italic: true, size: 9, color: { argb: "FF595959" } };
    ws3.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:5", margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.7, header: 0.3, footer: 0.3 } };
    ws3.headerFooter = { oddFooter: footer };
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
