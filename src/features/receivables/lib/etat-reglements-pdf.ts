import type { jsPDF } from "jspdf";
import { GREY, ORANGE, Pen, TINT, VIOLET, table, type Col, type Rgb } from "@/features/treasury/lib/deck-pdf";
import { formatDA, formatDate, formatDateTime } from "@/utils/format";

/** Facture en attente ou réglée, prête à être listée dans l'état. */
export interface EtatInvoice {
  branch: string;
  numero: string;
  libelle: string;
  periode: string;
  date: string | null;
  amount: number;
  /** Règlement (factures réglées seulement). */
  paidOn?: string | null;
  reference?: string;
}

/** Données de l'état des règlements d'un partenaire. */
export interface EtatReglements {
  partner: string;
  asOf: string;
  pending: EtatInvoice[];
  settled: EtatInvoice[];
}

/** Images de la charte et logo du partenaire (octets PNG), absents en test. */
export interface EtatAssets {
  logo: Uint8Array | null;
  footer: Uint8Array | null;
  company: Uint8Array | null;
}

/** Ligne de la situation d'une succursale. */
export interface EtatBranch {
  label: string;
  billed: number;
  settled: number;
  pending: number;
  countSettled: number;
  countPending: number;
  /** Part réglée du facturé, en % (une décimale). */
  rate: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;
const pct = (value: number): string => `${value.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const rateOf = (settled: number, billed: number): number => (billed > 0 ? Math.round((settled / billed) * 1000) / 10 : 0);
const sum = (rows: readonly EtatInvoice[]): number => round2(rows.reduce((total, row) => total + row.amount, 0));

/** Situation par succursale : facturé = réglé + en attente ; trié par reste à régler décroissant. */
export function etatBranches(data: Pick<EtatReglements, "pending" | "settled">): EtatBranch[] {
  const labels = [...new Set([...data.pending, ...data.settled].map((row) => row.branch))];
  return labels
    .map((label) => {
      const pending = data.pending.filter((row) => row.branch === label);
      const settled = data.settled.filter((row) => row.branch === label);
      const settledAmount = sum(settled);
      const pendingAmount = sum(pending);
      const billed = round2(settledAmount + pendingAmount);
      return { label, billed, settled: settledAmount, pending: pendingAmount, countSettled: settled.length, countPending: pending.length, rate: rateOf(settledAmount, billed) };
    })
    .sort((a, b) => b.pending - a.pending || a.label.localeCompare(b.label, "fr"));
}

/** Totaux de l'état : facturé, réglé, en attente et taux de règlement. */
export function etatTotals(data: Pick<EtatReglements, "pending" | "settled">): { billed: number; settled: number; pending: number; countSettled: number; countPending: number; rate: number } {
  const settled = sum(data.settled);
  const pending = sum(data.pending);
  const billed = round2(settled + pending);
  return { billed, settled, pending, countSettled: data.settled.length, countPending: data.pending.length, rate: rateOf(settled, billed) };
}

/** Dimensions d'un PNG lues dans son en-tête (largeur, hauteur) ; `null` si le fichier n'en est pas un. */
export function pngSize(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length < 24 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
  const read = (offset: number): number => ((bytes[offset] ?? 0) * 16777216) + ((bytes[offset + 1] ?? 0) << 16) + ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0);
  return { w: read(16), h: read(20) };
}

const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN = 14;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const LOGO_RATIO = 693 / 384;
const FOOTER_RATIO = 619 / 61;
/** Lignes de facture par page de détail. */
const ROWS_PER_PAGE = 16;
const GREEN: Rgb = [30, 120, 60];

function kpi(pen: Pen, x: number, y: number, w: number, label: string, value: string, note: string, accent: Rgb): void {
  pen.box(x, y, w, 30, { fill: TINT });
  pen.doc.setFillColor(...accent);
  pen.doc.rect(x, y, 2.2, 30, "F");
  pen.text(label, x + 6, y + 7, { size: 9, bold: true, color: VIOLET });
  pen.text(value, x + 6, y + 18, { size: 19, bold: true, maxWidth: w - 8 });
  pen.text(note, x + 6, y + 25.5, { size: 8.5, color: GREY, maxWidth: w - 8 });
}

/** Barre empilée : réglé (violet) puis en attente (orange). */
function stackedBar(pen: Pen, x: number, y: number, w: number, h: number, settled: number, pending: number): void {
  const total = settled + pending;
  pen.box(x, y, w, h, { fill: [235, 235, 235] });
  if (total <= 0) return;
  const settledW = (settled / total) * w;
  if (settledW > 0.4) {
    pen.doc.setFillColor(...VIOLET);
    pen.doc.rect(x, y, settledW, h, "F");
  }
  if (w - settledW > 0.4) {
    pen.doc.setFillColor(...ORANGE);
    pen.doc.rect(x + settledW, y, w - settledW, h, "F");
  }
}

function summaryPage(pen: Pen, data: EtatReglements): void {
  const totals = etatTotals(data);
  const branches = etatBranches(data);
  const gap = 5;
  const w = (CONTENT_W - 3 * gap) / 4;
  kpi(pen, MARGIN, 50, w, "Total facturé", formatDA(totals.billed), `${totals.countSettled + totals.countPending} facture(s)`, VIOLET);
  kpi(pen, MARGIN + (w + gap), 50, w, "Déjà réglé", formatDA(totals.settled), `${totals.countSettled} facture(s)`, GREEN);
  kpi(pen, MARGIN + 2 * (w + gap), 50, w, "En attente de règlement", formatDA(totals.pending), `${totals.countPending} facture(s)`, ORANGE);
  kpi(pen, MARGIN + 3 * (w + gap), 50, w, "Taux de règlement", pct(totals.rate), "du montant facturé", VIOLET);
  pen.text("Répartition du facturé", MARGIN, 90, { size: 11, bold: true, color: VIOLET });
  stackedBar(pen, MARGIN, 93, CONTENT_W, 7, totals.settled, totals.pending);
  pen.text(`Réglé ${pct(totals.rate)}`, MARGIN, 105, { size: 9, bold: true, color: VIOLET });
  pen.text(`En attente ${pct(totals.billed > 0 ? Math.round((100 - totals.rate) * 10) / 10 : 0)}`, PAGE_W - MARGIN, 105, { size: 9, bold: true, color: ORANGE, align: "right" });
  pen.text("Situation par succursale", MARGIN, 116, { size: 11, bold: true, color: VIOLET });
  const shown = branches.slice(0, 8);
  const cols: Col[] = [{ w: 44 }, { w: 33, align: "right" }, { w: 33, align: "right" }, { w: 33, align: "right" }, { w: 18, align: "right" }];
  table(
    pen,
    MARGIN,
    119,
    cols,
    ["Succursale", "Facturé (DA)", "Réglé (DA)", "En attente (DA)", "Taux"],
    shown.map((branch) => [branch.label, formatDA(branch.billed), formatDA(branch.settled), formatDA(branch.pending), pct(branch.rate)]),
    { size: 8.5, bold: [true, false, false, true], footRow: ["TOTAL", formatDA(totals.billed), formatDA(totals.settled), formatDA(totals.pending), pct(totals.rate)] },
  );
  const barX = 186;
  const barW = PAGE_W - MARGIN - barX;
  pen.text("Réglé / en attente par succursale", barX, 116, { size: 11, bold: true, color: VIOLET });
  const max = Math.max(1, ...shown.map((branch) => branch.billed));
  shown.forEach((branch, index) => {
    const top = 121 + index * 7.6;
    pen.text(branch.label, barX, top + 3, { size: 8.5, bold: true, maxWidth: 30 });
    stackedBar(pen, barX + 32, top, ((barW - 32) * branch.billed) / max, 4, branch.settled, branch.pending);
  });
  if (branches.length > shown.length) pen.text(`${branches.length - shown.length} autre(s) succursale(s) : voir le détail des pages suivantes.`, MARGIN, 187.5, { size: 8, bold: true });
  // Légende des couleurs, à droite du titre de la barre de répartition.
  pen.doc.setFillColor(...VIOLET);
  pen.doc.rect(PAGE_W - MARGIN - 60, 88.2, 4, 2.4, "F");
  pen.text("réglé", PAGE_W - MARGIN - 54, 90.2, { size: 8, bold: true });
  pen.doc.setFillColor(...ORANGE);
  pen.doc.rect(PAGE_W - MARGIN - 34, 88.2, 4, 2.4, "F");
  pen.text("en attente", PAGE_W - MARGIN - 28, 90.2, { size: 8, bold: true });
}

interface DetailPage {
  title: string;
  retenir: string;
  draw: () => void;
}

function chunks<T>(rows: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < rows.length; index += size) out.push(rows.slice(index, index + size));
  return out;
}

const dateText = (value: string | null | undefined): string => (value ? formatDate(value) : "–");

function detailPages(pen: Pen, data: EtatReglements): DetailPage[] {
  const pages: DetailPage[] = [];
  const sorted = (rows: EtatInvoice[]): EtatInvoice[] => [...rows].sort((a, b) => a.branch.localeCompare(b.branch, "fr") || (a.date ?? "").localeCompare(b.date ?? "") || a.numero.localeCompare(b.numero));
  const pending = sorted(data.pending);
  const settled = sorted(data.settled);
  const pendingCols: Col[] = [{ w: 44 }, { w: 40 }, { w: 98 }, { w: 30 }, { w: 51, align: "right" }];
  chunks(pending, ROWS_PER_PAGE).forEach((rows, index, all) => {
    const last = index === all.length - 1;
    pages.push({
      title: "Factures en attente de règlement",
      retenir: `${pending.length} facture(s) restent à régler pour ${formatDA(sum(pending))}.`,
      draw: () => {
        table(
          pen,
          MARGIN,
          50,
          pendingCols,
          ["Succursale", "N° facture", "Libellé", "Date de facture", "Montant (DA)"],
          rows.map((row) => [row.branch, row.numero || "sans n°", `${row.libelle}${row.periode ? ` (${row.periode})` : ""}`, dateText(row.date), formatDA(row.amount)]),
          { size: 8.5, bold: [false, true, false, false, true], ...(last ? { footRow: ["TOTAL EN ATTENTE", `${pending.length} facture(s)`, "", "", formatDA(sum(pending))] } : {}) },
        );
      },
    });
  });
  const settledCols: Col[] = [{ w: 40 }, { w: 36 }, { w: 80 }, { w: 28 }, { w: 40 }, { w: 49, align: "right" }];
  chunks(settled, ROWS_PER_PAGE).forEach((rows, index, all) => {
    const last = index === all.length - 1;
    pages.push({
      title: "Factures déjà réglées",
      retenir: `${settled.length} facture(s) réglées pour ${formatDA(sum(settled))}.`,
      draw: () => {
        table(
          pen,
          MARGIN,
          50,
          settledCols,
          ["Succursale", "N° facture", "Libellé", "Date de règlement", "Référence", "Montant réglé (DA)"],
          rows.map((row) => [row.branch, row.numero || "sans n°", `${row.libelle}${row.periode ? ` (${row.periode})` : ""}`, dateText(row.paidOn), row.reference || "–", formatDA(row.amount)]),
          { size: 8.5, bold: [false, true, false, false, false, true], ...(last ? { footRow: ["TOTAL RÉGLÉ", `${settled.length} facture(s)`, "", "", "", formatDA(sum(settled))] } : {}) },
        );
      },
    });
  });
  return pages;
}

/**
 * Dessine l'état des règlements d'un partenaire (A4 paysage) sur un document jsPDF vide : page de synthèse en tableau de bord,
 * puis le détail des factures en attente et des factures réglées. Charte Allo Assistance, logo du partenaire en haut à droite.
 * Renvoie le nombre de pages.
 */
export function drawEtatReglements(doc: jsPDF, data: EtatReglements, assets: EtatAssets, generatedAt: string, signer = ""): number {
  const author = signer || "Allo Assistance";
  doc.setProperties({ title: `État des règlements ${data.partner} au ${formatDate(data.asOf)}`, author, creator: author, subject: `Règlements ${data.partner}` });
  const pen = new Pen(doc);
  const totals = etatTotals(data);
  const pages: DetailPage[] = [
    {
      title: `État des règlements ${data.partner}`,
      retenir: `${totals.countSettled} facture(s) réglées pour ${formatDA(totals.settled)} (${pct(totals.rate)} du facturé). Il reste ${totals.countPending} facture(s) à régler pour ${formatDA(totals.pending)}.`,
      draw: () => summaryPage(pen, data),
    },
    ...detailPages(pen, data),
  ];
  const stamp = `${signer ? `Établi par ${signer}, le` : "Généré le"} ${formatDateTime(generatedAt)} (heure d'Alger)`;
  const companySize = assets.company ? pngSize(assets.company) : null;
  pages.forEach((page, index) => {
    if (index > 0) doc.addPage();
    if (assets.logo) doc.addImage(assets.logo, "PNG", MARGIN - 3, 4, 22 * LOGO_RATIO, 22);
    pen.text(page.title, MARGIN + 40, 17, { size: 20, bold: true, color: VIOLET, maxWidth: CONTENT_W - 40 - 40 });
    pen.line(MARGIN, 27, PAGE_W - MARGIN, 27, { color: ORANGE, width: 0.9 });
    if (assets.company && companySize) {
      // Logo du partenaire dans un cadre blanc de 38 × 22 mm, proportions respectées.
      const boxW = 38;
      const boxH = 22;
      const scale = Math.min(boxW / companySize.w, boxH / companySize.h);
      const width = companySize.w * scale;
      const height = companySize.h * scale;
      doc.addImage(assets.company, "PNG", PAGE_W - MARGIN - boxW + (boxW - width) / 2, 4 + (boxH - height) / 2, width, height);
    } else {
      pen.text(data.partner, PAGE_W - MARGIN, 12, { size: 12, bold: true, align: "right" });
    }
    pen.box(MARGIN, 31, CONTENT_W, 14, { fill: TINT });
    pen.doc.setFillColor(...ORANGE);
    pen.doc.rect(MARGIN, 31, 2.2, 14, "F");
    pen.text(`Situation au ${formatDate(data.asOf)}`, MARGIN + 6, 36, { size: 8.5, bold: true, color: VIOLET });
    pen.paragraph(page.retenir, MARGIN + 6, 40.5, CONTENT_W - 10, { size: 10, bold: true, maxLines: 2, lineHeight: 4.4 });
    pen.line(MARGIN, 189, PAGE_W - MARGIN, 189, { width: 0.3 });
    pen.text(stamp, MARGIN, 193, { size: 8 });
    pen.text("Allo Assistance", PAGE_W / 2, 193, { size: 8, bold: true, align: "center" });
    pen.text(`Page ${index + 1} / ${pages.length}`, PAGE_W - MARGIN, 193, { size: 8, align: "right" });
    if (assets.footer) {
      const width = 105;
      doc.addImage(assets.footer, "PNG", (PAGE_W - width) / 2, PAGE_H - 3 - width / FOOTER_RATIO, width, width / FOOTER_RATIO);
    }
    page.draw();
  });
  return pages.length;
}
