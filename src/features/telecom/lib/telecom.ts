import { daysBetween } from "@/utils/dates";

/** Opérateurs suivis. */
export const OPERATORS = ["Algérie Télécom", "Ooredoo", "Mobilis"] as const;
/** Nom d'un opérateur suivi. */
export type Operator = (typeof OPERATORS)[number];

/** Une facture d'opérateur : ce qui est à récupérer puis ce qui a été payé. */
export interface TelecomEntry {
  id: string;
  operateur: Operator;
  /** Ligne, contrat ou agence concernée (texte libre). */
  ligne: string;
  /** Mois facturé, « AAAA-MM ». */
  periode: string;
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
    out.push({ id: r.id, operateur, ligne: text("ligne"), periode: r.periode, montant, echeance: date("echeance"), recueLe: date("recueLe"), payeLe: date("payeLe"), commentaire: text("commentaire"), par: text("par"), le: text("le") });
  }
  return out;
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
    const rows = entries.filter((entry) => entry.operateur === operateur && entry.periode.startsWith(`${year}-`));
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
  date: string;
  montant: number;
  libelle: string;
}

/** Opérateur reconnu dans un libellé (bénéficiaire d'une demande de paiement ou libellé bancaire), `null` si aucun. */
export function operatorOf(text: string): Operator | null {
  const t = text.toUpperCase().replace(/\s+/g, " ");
  if (/OOREDOO|OREDOO/.test(t)) return "Ooredoo";
  if (/MOBILIS/.test(t)) return "Mobilis";
  if (/ALGERIE ?TEL|ALG[ÉE]RIE T[ÉE]L[ÉE]COM|\bATM ?MOBILIS\b/.test(t) && !/TELECOMPENS/.test(t.replace(/ALGERIE ?TEL/g, ""))) return "Algérie Télécom";
  return null;
}
