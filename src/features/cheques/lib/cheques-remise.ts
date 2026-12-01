import { round2 } from "@/utils/amounts";

/** Un chèque remis à la banque, couvrant plusieurs factures qui restent en attente jusqu'au rapprochement du relevé. */
export interface ChequeRemise {
  id: string;
  /** Numéro du chèque tel que saisi. */
  numero: string;
  banque: string;
  /** Montant global du chèque, en DA. */
  montant: number;
  /** Date de remise du chèque à la banque (AAAA-MM-JJ). */
  dateRemise: string;
  /** Identifiants internes des factures couvertes. */
  invoiceIds: string[];
  status: "remise" | "annule";
  by: string;
  at: string;
}

/** Clé de comparaison d'un numéro de chèque : les 7 derniers chiffres (au moins 5 chiffres), comme au rapprochement du relevé. */
export function chequeNumberKey(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 5 ? digits.slice(-7) : "";
}

/** Écart entre le montant global du chèque et la somme des factures cochées (positif : il manque des factures). */
export function remiseGap(global: number, amounts: readonly number[]): number {
  return round2(global - amounts.reduce((sum, amount) => sum + amount, 0));
}

/** La somme des factures est-elle égale au global du chèque (au centime près) ? */
export function remiseBalanced(global: number, amounts: readonly number[]): boolean {
  return global > 0 && Math.abs(remiseGap(global, amounts)) < 0.005;
}

/** Remise réduite à ce que le rapprochement du relevé doit connaître. */
export interface RemiseLite {
  id: string;
  numero: string;
  montant: number;
  invoiceIds: string[];
}

/**
 * Remise correspondant à une ligne de crédit du relevé : même numéro de chèque (lu dans le n° ou le libellé)
 * et même montant à 0,50 DA près. Sans numéro lisible, le montant seul ne suffit pas.
 */
export function remiseForLine(line: { sens: string; montant: number; numero: string; libelle: string }, remises: readonly RemiseLite[]): RemiseLite | null {
  if (line.sens !== "CREDIT") return null;
  const lineKeys = new Set<string>([chequeNumberKey(line.numero), ...(line.libelle.match(/\d{5,}/g) ?? []).map(chequeNumberKey)].filter(Boolean));
  return remises.find((remise) => Math.abs(remise.montant - line.montant) <= 0.5 && lineKeys.has(chequeNumberKey(remise.numero))) ?? null;
}
