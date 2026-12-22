import { round2 } from "@/utils/amounts";

/** Un des virements d'un virement global à recevoir : son montant et les factures qu'il règle. */
export interface RemiseLigne {
  montant: number;
  invoiceIds: string[];
}

/**
 * Un chèque remis à la banque, ou un virement global à recevoir (`mode` = « virement »), couvrant plusieurs factures
 * qui restent en attente jusqu'au rapprochement du relevé.
 */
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
  /** « cheque » (par défaut, anciennes saisies) ou « virement » : le numéro est alors une référence libre. */
  mode?: "cheque" | "virement";
  /** Payeur d'un virement global (GAM, TRUST…). */
  payeur?: string;
  /** Découpage d'un virement global en plusieurs virements (le relevé peut montrer le global ou chacun d'eux). */
  lignes?: RemiseLigne[];
  /** « DEBIT » : règlement global que NOUS faisons à un fournisseur (chèque remis ou virement), détecté sur une sortie du relevé. Absent : encaissement. */
  sens?: "DEBIT";
}

/** Écart accepté entre le global d'un virement et la somme de ses factures (arrondis de la banque, au centime). */
export const VIREMENT_TOLERANCE = 0.02;

/** La somme des factures est-elle égale au global d'un virement (à 2 centimes près) ? */
export function virementBalanced(global: number, amounts: readonly number[]): boolean {
  return global > 0 && Math.abs(remiseGap(global, amounts)) <= VIREMENT_TOLERANCE;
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
  mode?: "cheque" | "virement";
  lignes?: RemiseLigne[];
  /** « DEBIT » : règlement global à un fournisseur (sortie du relevé). */
  sens?: "DEBIT";
}

/**
 * Règlement global à un fournisseur correspondant à une ligne de débit du relevé : chèque (même numéro, même montant à 0,50 DA près)
 * ou virement (même montant, à condition qu'un seul règlement attendu corresponde).
 */
export function debitRemiseForLine(line: { sens: string; montant: number; numero: string; libelle: string }, remises: readonly RemiseLite[]): RemiseLite | null {
  if (line.sens !== "DEBIT") return null;
  const own = remises.filter((remise) => remise.sens === "DEBIT");
  const lineKeys = new Set<string>([chequeNumberKey(line.numero), ...(line.libelle.match(/\d{5,}/g) ?? []).map(chequeNumberKey)].filter(Boolean));
  const byCheque = own.find((remise) => remise.mode !== "virement" && Math.abs(remise.montant - line.montant) <= 0.5 && lineKeys.has(chequeNumberKey(remise.numero)));
  if (byCheque) return byCheque;
  const wires = own.filter((remise) => remise.mode === "virement" && Math.abs(remise.montant - line.montant) <= 0.5);
  return wires.length === 1 ? (wires[0] ?? null) : null;
}

/**
 * Remise correspondant à une ligne de crédit du relevé : même numéro de chèque (lu dans le n° ou le libellé)
 * et même montant à 0,50 DA près. Sans numéro lisible, le montant seul ne suffit pas.
 */
export function remiseForLine(line: { sens: string; montant: number; numero: string; libelle: string }, remises: readonly RemiseLite[]): RemiseLite | null {
  if (line.sens === "DEBIT") return debitRemiseForLine(line, remises);
  if (line.sens !== "CREDIT") return null;
  const credits = remises.filter((remise) => remise.sens !== "DEBIT");
  const wires = virementForLine(line.montant, credits);
  if (wires) return wires;
  const lineKeys = new Set<string>([chequeNumberKey(line.numero), ...(line.libelle.match(/\d{5,}/g) ?? []).map(chequeNumberKey)].filter(Boolean));
  return credits.find((remise) => Math.abs(remise.montant - line.montant) <= 0.5 && lineKeys.has(chequeNumberKey(remise.numero))) ?? null;
}

/**
 * Virement global à recevoir correspondant à une ligne de crédit : le montant est celui du global (toutes les factures)
 * ou celui d'un des virements du découpage (ses factures seulement), à 0,50 DA près. Si deux virements attendus portent le même
 * montant et couvrent des factures différentes, rien n'est choisi à la place de l'utilisateur.
 */
export function virementForLine(montant: number, remises: readonly RemiseLite[]): RemiseLite | null {
  const found: RemiseLite[] = [];
  for (const remise of remises) {
    if (remise.mode !== "virement") continue;
    if (Math.abs(remise.montant - montant) <= 0.5) found.push(remise);
    else for (const ligne of remise.lignes ?? []) if (Math.abs(ligne.montant - montant) <= 0.5) found.push({ ...remise, montant: ligne.montant, invoiceIds: ligne.invoiceIds });
  }
  const keys = new Set(found.map((item) => [...item.invoiceIds].sort().join("|")));
  return found.length > 0 && keys.size === 1 ? (found[0] ?? null) : null;
}
