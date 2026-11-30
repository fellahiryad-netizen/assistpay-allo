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

/** Envoi non rejeté, avec son titre global. */
export interface TitleBatch {
  id: string;
  ref: string;
  debit: number;
}

/** Débit du relevé dont le titre peut être remplacé. */
export interface TitleLine {
  id: string;
  libelle: string;
  montant: number;
  refused: string[];
  claimedBy: string | null;
}

/** Titre à appliquer à une ligne du relevé. */
export interface TitleTarget {
  lineId: string;
  batchId: string;
  title: string;
}

/**
 * Lignes dont le titre doit devenir celui de l'envoi : un seul envoi possible pour le montant, une seule ligne possible pour cet envoi
 * (ou ligne déjà rattachée à cet envoi). Les cas douteux sont laissés à la main.
 */
export function titleTargets(batches: readonly TitleBatch[], lines: readonly TitleLine[]): TitleTarget[] {
  const candidates = new Map<string, TitleBatch[]>();
  for (const line of lines) {
    candidates.set(
      line.id,
      batches.filter((batch) => batch.debit > 0 && batch.ref && Math.abs(batch.debit - line.montant) < 0.01 && !line.refused.includes(batch.id) && (!line.claimedBy || line.claimedBy === batch.id)),
    );
  }
  const out: TitleTarget[] = [];
  for (const line of lines) {
    const found = candidates.get(line.id) ?? [];
    const batch = found.length === 1 ? found[0] : undefined;
    if (!batch) continue;
    const rivals = lines.filter((other) => other.id !== line.id && (candidates.get(other.id) ?? []).some((entry) => entry.id === batch.id));
    if (rivals.length > 0 && line.claimedBy !== batch.id) continue;
    if (line.libelle !== batch.ref) out.push({ lineId: line.id, batchId: batch.id, title: batch.ref });
  }
  return out;
}
