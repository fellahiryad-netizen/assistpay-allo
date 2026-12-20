import { daysBetween } from "@/utils/dates";

/** Opérateurs suivis. */
export const OPERATORS = ["Algérie Télécom", "Ooredoo", "Mobilis", "Djezzy"] as const;
/** Nom d'un opérateur suivi. */
export type Operator = (typeof OPERATORS)[number];

/** Une facture d'opérateur : ce qui est à récupérer puis ce qui a été payé. */
export interface TelecomEntry {
  id: string;
  operateur: Operator;
  /** Ligne, contrat ou agence concernée (texte libre). */
  ligne: string;
  /** Premier mois couvert, « AAAA-MM ». */
  periode: string;
  /** Dernier mois couvert (paiement de plusieurs mois à la fois, bimestre…), « AAAA-MM » ; vide si un seul mois. */
  periodeFin: string;
  /** Montant de la facture ou du paiement, en DA. */
  montant: number;
  /** Date limite de paiement (avant blocage des lignes), « AAAA-MM-JJ » ou vide. */
  echeance: string;
  /** Date de récupération de la facture, ou vide si pas encore récupérée. */
  recueLe: string;
  /** Date de paiement, ou vide si pas encore payé. */
  payeLe: string;
  /** Commentaire libre (par exemple la mensualité payée). */
  commentaire: string;
  par: string;
  le: string;
}

/** État d'une facture télécom. */
export type TelecomStatus = "payee" | "a_payer" | "a_recuperer";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Lit les entrées enregistrées en ignorant tout ce qui est mal formé (la donnée est tolérante, jamais bloquante). */
export function parseTelecom(value: unknown): TelecomEntry[] {
  if (!Array.isArray(value)) return [];
  const out: TelecomEntry[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const operateur = OPERATORS.find((name) => name === r.operateur);
    const montant = typeof r.montant === "number" && Number.isFinite(r.montant) ? r.montant : null;
    if (!operateur || montant === null || typeof r.id !== "string" || typeof r.periode !== "string" || !PERIOD.test(r.periode)) continue;
    const text = (key: string): string => (typeof r[key] === "string" ? (r[key] as string) : "");
    const date = (key: string): string => (DATE.test(text(key)) ? text(key) : "");
    const fin = PERIOD.test(text("periodeFin")) && text("periodeFin") > r.periode ? text("periodeFin") : "";
    out.push({ id: r.id, operateur, ligne: text("ligne"), periode: r.periode, periodeFin: fin, montant, echeance: date("echeance"), recueLe: date("recueLe"), payeLe: date("payeLe"), commentaire: text("commentaire"), par: text("par"), le: text("le") });
  }
  return out;
}

/** Mois « AAAA-MM » couverts par une entrée (un seul, ou de `periode` à `periodeFin`, 36 mois au plus). */
export function monthsOf(entry: Pick<TelecomEntry, "periode" | "periodeFin">): string[] {
  const out = [entry.periode];
  if (!entry.periodeFin) return out;
  let [year, month] = [Number(entry.periode.slice(0, 4)), Number(entry.periode.slice(5, 7))];
  while (out.length < 36) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key > entry.periodeFin) break;
    out.push(key);
  }
  return out;
}

/** Une entrée concerne-t-elle l'année donnée (au moins un mois couvert dans l'année) ? */
export function coversYear(entry: Pick<TelecomEntry, "periode" | "periodeFin">, year: number): boolean {
  return monthsOf(entry).some((month) => month.startsWith(`${year}-`));
}

/** État : payée si une date de paiement existe ; à payer si la facture est récupérée ; sinon à récupérer. */
export function statusOf(entry: Pick<TelecomEntry, "payeLe" | "recueLe">): TelecomStatus {
  if (entry.payeLe) return "payee";
  return entry.recueLe ? "a_payer" : "a_recuperer";
}

/** Niveau d'alerte d'une facture non payée : en retard (échéance dépassée), proche (5 jours ou moins) ou aucun. */
export function alertOf(entry: Pick<TelecomEntry, "payeLe" | "echeance">, today: string): "retard" | "proche" | null {
  if (entry.payeLe || !entry.echeance) return null;
  const days = daysBetween(today, entry.echeance);
  if (days < 0) return "retard";
  return days <= 5 ? "proche" : null;
}

/** Totaux par opérateur sur une année : payé, reste à payer, nombre de factures en retard. */
export interface OperatorSummary {
  operateur: Operator;
  paid: number;
  pending: number;
  late: number;
  lastPayment: string;
}

/** Synthèse par opérateur pour l'année donnée (sur la période facturée). */
export function summarize(entries: readonly TelecomEntry[], year: number, today: string): OperatorSummary[] {
  return OPERATORS.map((operateur) => {
    const rows = entries.filter((entry) => entry.operateur === operateur && coversYear(entry, year));
    return {
      operateur,
      paid: Math.round(rows.filter((row) => row.payeLe).reduce((total, row) => total + row.montant, 0) * 100) / 100,
      pending: Math.round(rows.filter((row) => !row.payeLe).reduce((total, row) => total + row.montant, 0) * 100) / 100,
      late: rows.filter((row) => alertOf(row, today) === "retard").length,
      lastPayment: rows.map((row) => row.payeLe).filter(Boolean).sort().at(-1) ?? "",
    };
  });
}

/** Paiement retrouvé dans une demande de paiement ou le relevé, que l'utilisateur peut reprendre dans le suivi. */
export interface TelecomSuggestion {
  source: "Demande de paiement" | "Relevé bancaire";
  operateur: Operator;
  /** Mois payés, quand la demande de paiement les indique (sinon vides). */
  periode: string;
  periodeFin: string;
  ligne: string;
  date: string;
  montant: number;
  libelle: string;
}

/** Opérateur reconnu dans un libellé (bénéficiaire d'une demande de paiement ou libellé bancaire), `null` si aucun. Ooredoo = Wataniya / Nedjma ; Djezzy = Orascom Telecom Algérie. */
export function operatorOf(text: string): Operator | null {
  const t = text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
  if (/OOREDOO|OREDOO|WATANIYA|WATANYA|WATANIA|NEDJMA/.test(t)) return "Ooredoo";
  if (/MOBILIS/.test(t)) return "Mobilis";
  if (/DJEZZY|DJEZZ|ORASCOM|\bOTA\b/.test(t)) return "Djezzy";
  if (/ALGERIE ?TELECOM|\bA\.?T\.?\b ?(SPA|ALGERIE)|ALGERIE TEL\b|ALGERIE TELE\b/.test(t)) return "Algérie Télécom";
  return null;
}

/** Mois payés saisis dans une demande de paiement (stockés dans les données complémentaires de la demande). */
export interface DpMonths {
  periode: string;
  periodeFin: string;
  ligne: string;
}

/** Lit les mois payés d'une demande ; `null` s'ils n'ont pas été saisis. */
export function readDpMonths(extra: unknown): DpMonths | null {
  const raw = extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>).telecom : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.periode !== "string" || !PERIOD.test(r.periode)) return null;
  const fin = typeof r.periodeFin === "string" && PERIOD.test(r.periodeFin) && r.periodeFin > r.periode ? r.periodeFin : "";
  return { periode: r.periode, periodeFin: fin, ligne: typeof r.ligne === "string" ? r.ligne : "" };
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const monthText = (periode: string): string => `${MONTHS[Number(periode.slice(5, 7)) - 1] ?? ""} ${periode.slice(0, 4)}`;
const MARK = " – Mois payés : ";

/** Texte des mois payés, ajouté à la nature de la demande pour qu'il figure sur la demande imprimée. */
export function monthsText(months: Pick<DpMonths, "periode" | "periodeFin">): string {
  return months.periodeFin ? `${monthText(months.periode)} à ${monthText(months.periodeFin)}` : monthText(months.periode);
}

/** Nature de la demande avec (ou sans, si `months` est null) la mention des mois payés, sans jamais la répéter. */
export function natureWithMonths(nature: string, months: Pick<DpMonths, "periode" | "periodeFin"> | null): string {
  const base = nature.includes(MARK) ? nature.slice(0, nature.indexOf(MARK)) : nature;
  return months ? `${base}${MARK}${monthsText(months)}` : base;
}
/** Ligne de la grille de couverture : un opérateur + une ligne, avec l'état de chacun des 12 mois de l'année. */
export interface CoverageRow {
  operateur: Operator;
  ligne: string;
  /** État par mois (index 0 = janvier) : `null` = rien de saisi pour ce mois. */
  months: (null | "payee" | "a_payer" | "a_recuperer" | "retard")[];
}

/** Grille « quels mois sont couverts » pour une année : un paiement de plusieurs mois colore tous les mois qu'il couvre. */
export function coverage(entries: readonly TelecomEntry[], year: number, today: string): CoverageRow[] {
  const rows = new Map<string, CoverageRow>();
  for (const entry of entries) {
    if (!coversYear(entry, year)) continue;
    const key = `${entry.operateur}|${entry.ligne.trim().toUpperCase()}`;
    const row = rows.get(key) ?? { operateur: entry.operateur, ligne: entry.ligne, months: Array.from({ length: 12 }, () => null) };
    const state = alertOf(entry, today) === "retard" ? "retard" : statusOf(entry);
    for (const month of monthsOf(entry)) {
      if (month.startsWith(`${year}-`)) row.months[Number(month.slice(5, 7)) - 1] = state;
    }
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.operateur.localeCompare(b.operateur) || a.ligne.localeCompare(b.ligne, "fr"));
}

