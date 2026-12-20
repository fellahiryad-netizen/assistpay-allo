import { daysBetween } from "@/utils/dates";

/** Opérateurs suivis. */
export const OPERATORS = ["Algérie Télécom", "Ooredoo", "Mobilis", "Djezzy"] as const;
/** Nom d'un opérateur suivi. */
export type Operator = (typeof OPERATORS)[number];

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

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

/** Une facture ou un paiement d'opérateur, lu dans les factures fournisseurs et les demandes de paiement (la saisie reste là-bas). */
export interface TelecomItem {
  id: string;
  source: "Facture fournisseur" | "Demande de paiement";
  /** Adresse de la fiche (facture ou demande) pour la modifier. */
  href: string;
  operateur: Operator;
  /** N° de facture ou référence de la demande. */
  ref: string;
  libelle: string;
  montant: number;
  /** Mois couverts, « AAAA-MM » ; vide si impossible à déterminer. */
  months: string[];
  /** D'où viennent les mois : saisis dans la demande, lus dans le libellé, ou simplement déduits de la date de facture. */
  monthsFrom: "demande" | "libelle" | "date" | "aucun";
  dateFacture: string;
  payeLe: string;
  paye: boolean;
}

const MONTH_WORDS: ReadonlyArray<readonly [RegExp, number]> = [
  [/\bJANV(IER)?\b|\bJAN\b/, 1],
  [/\bFEV(R(IER)?)?\b/, 2],
  [/\bMARS\b|\bMAR\b/, 3],
  [/\bAVR(IL)?\b/, 4],
  [/\bMAI\b/, 5],
  [/\bJUIN\b/, 6],
  [/\bJUIL(LET)?\b/, 7],
  [/\bAOUT\b|\bAOU\b/, 8],
  [/\bSEP(T(EMBRE)?)?\b/, 9],
  [/\bOCT(OBRE)?\b/, 10],
  [/\bNOV(EMBRE)?\b/, 11],
  [/\bDEC(EMBRE)?\b/, 12],
];

/**
 * Mois cités dans un libellé libre (« Mensualité Mars Avril 2025 », « PAIEMENT JUILLET / AOUT2026 », « SEP+OCT 2023 »).
 * L'année est celle écrite dans le libellé, à défaut `fallbackYear`. Reconnaît aussi un paiement annuel (« Paiement annuel des sim »,
 * les 12 mois de l'année) et une avance « jusqu'à décembre 2026 » (du mois de paiement `startMonth`, ou janvier, jusqu'au mois cité).
 * Vide si aucun mois n'est reconnu.
 */
export function monthsFromText(text: string, fallbackYear: number, startMonth = 1): string[] {
  const t = text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/(\d)([A-Z])/g, "$1 $2").replace(/([A-Z])(\d)/g, "$1 $2");
  const year = /\b(20\d{2})\b/.exec(t)?.[1] ?? String(fallbackYear);
  const key = (month: number): string => `${year}-${String(month).padStart(2, "0")}`;
  const found = MONTH_WORDS.filter(([word]) => word.test(t)).map(([, month]) => month);
  if (/\bJUSQU/.test(t) && found.length > 0) {
    const end = Math.max(...found);
    const start = startMonth <= end ? startMonth : 1;
    return Array.from({ length: end - start + 1 }, (_, index) => key(start + index));
  }
  if (found.length > 0) return found.map(key);
  if (/\bANNUEL|\bANNUELLE|\bANNUELLEMENT|\bPAR AN\b|\bANNEE\b/.test(t)) return Array.from({ length: 12 }, (_, index) => key(index + 1));
  return [];
}

/** Mois « AAAA-MM » couverts entre deux bornes (le dernier mois seul si `fin` est vide), 36 au plus. */
export function monthsBetween(debut: string, fin: string): string[] {
  const out = [debut];
  if (!fin || fin <= debut) return out;
  let year = Number(debut.slice(0, 4));
  let month = Number(debut.slice(5, 7));
  while (out.length < 36) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key > fin) break;
    out.push(key);
  }
  return out;
}

/** Mois d'un élément pour une année donnée : au moins un mois couvert dans l'année. */
export function itemInYear(item: Pick<TelecomItem, "months" | "dateFacture" | "payeLe">, year: number): boolean {
  if (item.months.length > 0) return item.months.some((month) => month.startsWith(`${year}-`));
  return (item.dateFacture || item.payeLe).startsWith(`${year}-`);
}

/** Synthèse par opérateur pour une année : payé, en attente, nombre de mois sans rien (jusqu'au mois courant). */
export interface OperatorSummary {
  operateur: Operator;
  paid: number;
  pending: number;
  pendingCount: number;
  missing: string[];
  lastPayment: string;
}

/** État d'un mois pour un opérateur. */
export type MonthState = "payee" | "a_payer" | "manque" | null;

/** Grille « mois couverts » d'un opérateur sur une année : payé, facture en attente, mois passé sans rien, ou futur (null). */
export function monthGrid(items: readonly TelecomItem[], operateur: Operator, year: number, today: string): MonthState[] {
  const rows = items.filter((item) => item.operateur === operateur);
  return Array.from({ length: 12 }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, "0")}`;
    const covering = rows.filter((item) => item.months.includes(key));
    if (covering.some((item) => item.paye)) return "payee";
    if (covering.length > 0) return "a_payer";
    return key <= today.slice(0, 7) ? "manque" : null;
  });
}

/** Totaux et mois manquants par opérateur ; un paiement de plusieurs mois est compté une seule fois. */
export function summarize(items: readonly TelecomItem[], year: number, today: string): OperatorSummary[] {
  return OPERATORS.map((operateur) => {
    const rows = items.filter((item) => item.operateur === operateur && itemInYear(item, year));
    const grid = monthGrid(items, operateur, year, today);
    return {
      operateur,
      paid: Math.round(rows.filter((row) => row.paye).reduce((total, row) => total + row.montant, 0) * 100) / 100,
      pending: Math.round(rows.filter((row) => !row.paye).reduce((total, row) => total + row.montant, 0) * 100) / 100,
      pendingCount: rows.filter((row) => !row.paye).length,
      missing: grid.flatMap((state, index) => (state === "manque" ? [`${year}-${String(index + 1).padStart(2, "0")}`] : [])),
      lastPayment: rows.map((row) => row.payeLe).filter(Boolean).sort().at(-1) ?? "",
    };
  });
}

/** Jours écoulés depuis la date de facture d'une facture non payée (0 si payée ou sans date). */
export function waitingDays(item: Pick<TelecomItem, "paye" | "dateFacture">, today: string): number {
  return item.paye || !item.dateFacture ? 0 : Math.max(0, daysBetween(item.dateFacture, today));
}
