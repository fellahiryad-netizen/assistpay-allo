/** Résultat du traitement d'un lot : chaque élément réussit ou échoue seul. */
export interface BatchOutcome<K> {
  /** Clés des éléments traités avec succès (y compris ceux déjà traités auparavant). */
  done: K[];
  /** Éléments refusés, avec la raison à afficher. */
  failures: Array<{ key: K; reason: string }>;
}

/**
 * Traite les éléments un par un : une erreur sur un élément n'arrête pas les suivants.
 * Le traitement renvoie `null` si l'élément est réussi, sinon la raison de l'échec (texte en français).
 * Une exception levée par le traitement est transformée en échec de cet élément seul.
 */
export async function processEach<T, K>(items: readonly T[], keyOf: (item: T) => K, work: (item: T) => Promise<string | null>): Promise<BatchOutcome<K>> {
  const outcome: BatchOutcome<K> = { done: [], failures: [] };
  for (const item of items) {
    const key = keyOf(item);
    try {
      const reason = await work(item);
      if (reason === null) outcome.done.push(key);
      else outcome.failures.push({ key, reason });
    } catch (error) {
      outcome.failures.push({ key, reason: error instanceof Error && error.message ? error.message : "Erreur inattendue." });
    }
  }
  return outcome;
}
