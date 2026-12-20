import { daysBetween } from "@/utils/dates";

/** Opérateurs suivis. */
export const OPERATORS = ["Algérie Télécom", "Ooredoo", "Mobilis", "Djezzy"] as const;
/** Opérateurs sans ligne pour le moment : ils n'apparaissent (cartes, grille, alertes) que s'il existe une facture ou une demande à leur nom. */
export const OPTIONAL_OPERATORS: readonly string[] = ["Djezzy"];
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

/** Types de lignes d'Algérie Télécom suivis séparément. */
export const AT_LINES = ["Voix IP", "Ligne fixe"] as const;

/** Mois payés et type de ligne saisis sur une facture fournisseur d'opérateur. */
export interface TelecomInput {
  periode: string;
  periodeFin: string;
  ligne: string;
}

/**
 * Contrôle de la saisie télécom d'une facture fournisseur. Rien à contrôler si le tiers n'est pas un opérateur ;
 * `required` : à la création, les mois (et le type de ligne pour Algérie Télécom) sont obligatoires.
 * Renvoie le message d'erreur en français, ou `null` si tout est bon.
 */
export function telecomInputProblem(tiers: string, telecom: TelecomInput | null | undefined, required: boolean): string | null {
  const operator = operatorOf(tiers);
  if (!operator) return null;
  if (!telecom || !telecom.periode) return required ? "Opérateur télécom : indiquez le premier mois payé (et le dernier si plusieurs mois à la fois)." : null;
  if (!PERIOD.test(telecom.periode)) return "Premier mois payé invalide.";
  if (telecom.periodeFin && !PERIOD.test(telecom.periodeFin)) return "Dernier mois payé invalide.";
  if (telecom.periodeFin && telecom.periodeFin < telecom.periode) return "Le dernier mois doit être après le premier.";
  if (operator === "Algérie Télécom" && !AT_LINES.some((name) => name === telecom.ligne)) return "Algérie Télécom : choisissez le type de ligne (voix IP ou ligne fixe).";
  return null;
}

/** Type de ligne Algérie Télécom lu dans un texte libre (« voix ip », « VOIP », « ligne fixe »…), vide si rien de reconnu. */
export function lineOf(text: string): string {
  const t = text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const voip = /VOIX ?(SUR )?IP|\bVOIP\b|\bV\.?O\.?I\.?P\b|\bIP\b|\b0?982 ?\d{6}\b/.test(t);
  const fixe = /\bFIXE\b|\bADSL\b|\bFILAIRE\b|\bLF\b|\b0?23 ?\d{6}\b/.test(t);
  // Les numéros en 0982 sont des lignes voix IP, ceux en 023 des lignes fixes ; si les deux sont cités, on ne tranche pas.
  if (voip && !fixe) return "Voix IP";
  if (fixe && !voip) return "Ligne fixe";
  return "";
}

/** Une facture ou un paiement d'opérateur, lu dans les factures fournisseurs et les demandes de paiement (la saisie reste là-bas). */
export interface TelecomItem {
  id: string;
  source: "Facture fournisseur" | "Demande de paiement";
  /** Adresse de la fiche (facture ou demande) pour la modifier. */
  href: string;
  operateur: Operator;
  /** Type de ligne (Algérie Télécom : « Voix IP » ou « Ligne fixe ») ; vide si non précisé. */
  ligne: string;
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
export function monthsFromText(text: string, fallbackYear: number, payMonth?: number): string[] {
  const t = text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/(\d)([A-Z])/g, "$1 $2").replace(/([A-Z])(\d)/g, "$1 $2");
  const written = /\b(20\d{2})\b/.exec(t)?.[1];
  const found = MONTH_WORDS.filter(([word]) => word.test(t)).map(([, month]) => month);
  // Sans année écrite, un mois postérieur au mois de paiement ne peut être que de l'année précédente (« nov et décembre » payé en janvier).
  const key = (month: number): string => `${written ?? (payMonth !== undefined && month > payMonth ? fallbackYear - 1 : fallbackYear)}-${String(month).padStart(2, "0")}`;
  // « 06/2025 jusqu'au 06/2026 » : de mois/année à mois/année.
  const span = /\b(\d{1,2}) ?\/ ?(20\d{2})\b.*?\b(\d{1,2}) ?\/ ?(20\d{2})\b/.exec(t);
  if (span) {
    const from = `${span[2]}-${String(span[1]).padStart(2, "0")}`;
    const to = `${span[4]}-${String(span[3]).padStart(2, "0")}`;
    if (PERIOD.test(from) && PERIOD.test(to) && to >= from) return monthsBetween(from, to);
  }
  if (/\bJUSQU/.test(t) && found.length > 0) {
    const end = Math.max(...found);
    const start = payMonth !== undefined && payMonth <= end ? payMonth : 1;
    return Array.from({ length: end - start + 1 }, (_, index) => `${written ?? fallbackYear}-${String(start + index).padStart(2, "0")}`);
  }
  if (found.length > 0) return found.map(key);
  if (/\bANNUEL|\bANNUELLE|\bANNUELLEMENT|\bPAR AN\b|\bANNEE\b/.test(t)) return Array.from({ length: 12 }, (_, index) => `${written ?? fallbackYear}-${String(index + 1).padStart(2, "0")}`);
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
  /** Nombre de mois sans rien, toutes lignes de l'opérateur confondues. */
  missingCount: number;
  lastPayment: string;
}

/** État d'un mois pour une ligne. */
export type MonthState = "payee" | "a_payer" | "manque" | null;

/** Une ligne de la grille : un opérateur (et, pour Algérie Télécom, un type de ligne) avec l'état des 12 mois. */
export interface CoverageRow {
  operateur: Operator;
  ligne: string;
  label: string;
  states: MonthState[];
  /** Mois « AAAA-MM » écoulés sans facture ni paiement. */
  missing: string[];
}

/** Grille des mois couverts : Algérie Télécom en deux lignes (voix IP, ligne fixe). */
export function coverageRows(items: readonly TelecomItem[], year: number, today: string): CoverageRow[] {
  const rows: CoverageRow[] = [];
  for (const operateur of OPERATORS) {
    const own = items.filter((item) => item.operateur === operateur);
    if (OPTIONAL_OPERATORS.includes(operateur) && own.length === 0) continue;
    // Algérie Télécom : toujours deux lignes (voix IP, ligne fixe) ; les paiements sans type sont signalés à part, pas en troisième ligne.
    const lignes: string[] = operateur === "Algérie Télécom" ? [...AT_LINES] : [""];
    for (const ligne of lignes) {
      const scope = operateur === "Algérie Télécom" ? own.filter((item) => (AT_LINES.includes(item.ligne as never) ? item.ligne : "") === ligne) : own;
      const states: MonthState[] = Array.from({ length: 12 }, (_, index) => {
        const key = `${year}-${String(index + 1).padStart(2, "0")}`;
        const covering = scope.filter((item) => item.months.includes(key));
        if (covering.some((item) => item.paye)) return "payee";
        if (covering.length > 0) return "a_payer";
        // La ligne fixe d'Algérie Télécom est à jour par nature (très peu de factures) : on la montre, sans jamais la signaler « Manque ».
        return key <= today.slice(0, 7) && ligne !== "Ligne fixe" ? "manque" : null;
      });
      rows.push({
        operateur,
        ligne,
        label: operateur === "Algérie Télécom" ? `${operateur} – ${ligne}` : operateur,
        states,
        missing: states.flatMap((state, index) => (state === "manque" ? [`${year}-${String(index + 1).padStart(2, "0")}`] : [])),
      });
    }
  }
  return rows;
}

/** Totaux par opérateur ; un paiement de plusieurs mois est compté une seule fois. */
export function summarize(items: readonly TelecomItem[], year: number, today: string): OperatorSummary[] {
  const coverage = coverageRows(items, year, today);
  return OPERATORS.map((operateur) => {
    const rows = items.filter((item) => item.operateur === operateur && itemInYear(item, year));
    return {
      operateur,
      paid: Math.round(rows.filter((row) => row.paye).reduce((total, row) => total + row.montant, 0) * 100) / 100,
      pending: Math.round(rows.filter((row) => !row.paye).reduce((total, row) => total + row.montant, 0) * 100) / 100,
      pendingCount: rows.filter((row) => !row.paye).length,
      missingCount: coverage.filter((row) => row.operateur === operateur).reduce((total, row) => total + row.missing.length, 0),
      lastPayment: rows.map((row) => row.payeLe).filter(Boolean).sort().at(-1) ?? "",
    };
  });
}

/** Jours écoulés depuis la date de facture d'une facture non payée (0 si payée ou sans date). */
export function waitingDays(item: Pick<TelecomItem, "paye" | "dateFacture">, today: string): number {
  return item.paye || !item.dateFacture ? 0 : Math.max(0, daysBetween(item.dateFacture, today));
}

/** Paiements Algérie Télécom dont le type de ligne (voix IP ou ligne fixe) n'est pas encore connu. */
export function untypedAt(items: readonly TelecomItem[]): TelecomItem[] {
  return items.filter((item) => item.operateur === "Algérie Télécom" && !AT_LINES.some((name) => name === item.ligne));
}
