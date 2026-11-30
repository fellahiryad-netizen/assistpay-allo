/** Une ligne du relevé candidate pour un envoi de virements. */
export interface MatchLine {
  id: string;
  date: string;
  libelle: string;
  montant: number;
  status: string;
  /** Envois déjà refusés pour cette ligne. */
  refused: string[];
  /** Envoi pour lequel cette ligne a déjà été validée, s'il y en a un. */
  claimedBy: string | null;
}

/** Un envoi à rapprocher. */
export interface MatchBatch {
  id: string;
  debit: number;
}

/** Proposition de rapprochement. */
export interface MatchProposal {
  batchId: string;
  line: MatchLine;
  /** Plusieurs envois ou plusieurs lignes possibles : à choisir à la main. */
  ambiguous: boolean;
}

/**
 * Propose, pour chaque envoi, les lignes du relevé de même montant (au centime) qui ne sont ni refusées
 * ni déjà validées pour un autre envoi. Une proposition est « ambiguë » quand la ligne convient à plusieurs envois
 * ou que l'envoi a plusieurs lignes possibles.
 */
export function proposeMatches(batches: readonly MatchBatch[], lines: readonly MatchLine[]): MatchProposal[] {
  const pairs: Array<{ batch: MatchBatch; line: MatchLine }> = [];
  for (const batch of batches) {
    if (batch.debit <= 0) continue;
    for (const line of lines) {
      if (Math.abs(line.montant - batch.debit) >= 0.01) continue;
      if (line.refused.includes(batch.id)) continue;
      if (line.claimedBy && line.claimedBy !== batch.id) continue;
      pairs.push({ batch, line });
    }
  }
  return pairs.map(({ batch, line }) => ({
    batchId: batch.id,
    line,
    ambiguous: pairs.filter((other) => other.line.id === line.id).length > 1 || pairs.filter((other) => other.batch.id === batch.id).length > 1,
  }));
}
