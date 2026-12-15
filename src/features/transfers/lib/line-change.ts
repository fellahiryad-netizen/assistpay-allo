import type { TransferLine } from "@/features/transfers/services/transfer-lines";
import { round2 } from "@/utils/amounts";

/** Demande d'ajout ou de retrait d'une ligne de virement dans un envoi déjà établi. */
export interface BatchChange {
  id: string;
  op: "ajouter" | "retirer";
  /** attente : en attente de la décision d'un administrateur ; valide : appliquée ; refuse : refusée. */
  statut: "attente" | "valide" | "refuse";
  /** Numéro de la ligne à retirer (retrait uniquement). */
  row: number;
  nom: string;
  prenom: string;
  adresse: string;
  /** RIB de la ligne concernée (20 chiffres). */
  rib: string;
  montant: number;
  motif: string;
  parNom: string;
  le: string;
  decideParNom: string;
  decideLe: string;
  motifRefus: string;
}

/** Résultat de l'application d'une demande sur les lignes d'un envoi. */
export type LineChangeResult = { ok: true; lines: TransferLine[]; credit: number; nb: number } | { ok: false; error: string };

function ribOf(line: TransferLine): string {
  return `${line.banque}${line.agence}${line.compte}${line.cle.padStart(2, "0")}`;
}

/** Montant total et nombre des virements (lignes C) d'un envoi. */
export function creditTotals(lines: readonly TransferLine[]): { credit: number; nb: number } {
  const credits = lines.filter((line) => line.sens === "C");
  return { credit: round2(credits.reduce((sum, line) => sum + line.montant, 0)), nb: credits.length };
}

/**
 * Applique une demande d'ajout ou de retrait sur les lignes d'un envoi, puis recalcule la ligne débitrice (D) :
 * son montant devient le total des virements. Refuse si la ligne a changé entre-temps, si le prestataire est déjà dans
 * l'envoi (la banque refuse deux virements au même compte) ou si l'envoi deviendrait vide.
 */
export function applyLineChange(lines: readonly TransferLine[], change: Pick<BatchChange, "op" | "row" | "nom" | "prenom" | "adresse" | "rib" | "montant">): LineChangeResult {
  let next: TransferLine[];
  if (change.op === "retirer") {
    const target = lines.find((line) => line.sens === "C" && line.row === change.row);
    if (!target) return { ok: false, error: "Cette ligne n'existe plus dans l'envoi." };
    if (ribOf(target) !== change.rib || Math.abs(target.montant - change.montant) > 0.005) return { ok: false, error: "Cette ligne a été modifiée depuis la demande : refaites la demande." };
    next = lines.filter((line) => line !== target);
  } else {
    const compte = change.rib.slice(0, 3) + change.rib.slice(8, 18);
    if (lines.some((line) => line.sens === "C" && `${line.banque}${line.compte}` === compte)) return { ok: false, error: "Ce prestataire a déjà un virement dans cet envoi (la banque refuse deux virements au même compte)." };
    const row = lines.reduce((max, line) => Math.max(max, line.row), 2) + 1;
    next = [
      ...lines,
      { row, banque: change.rib.slice(0, 3), agence: change.rib.slice(3, 8), compte: change.rib.slice(8, 18), cle: change.rib.slice(18), nom: change.nom, prenom: change.prenom, adresse: change.adresse, montant: round2(change.montant), sens: "C" },
    ];
  }
  const totals = creditTotals(next);
  if (totals.nb === 0) return { ok: false, error: "L'envoi ne peut pas être vide : rejetez-le plutôt." };
  return { ok: true, lines: next.map((line) => (line.sens === "D" ? { ...line, montant: totals.credit } : line)), ...totals };
}
