/**
 * Photo complète d'un enregistrement avant suppression, en valeurs simples (dates en texte, montants en texte, objets en JSON) :
 * de quoi le retrouver et le recréer à la main si la suppression était une erreur.
 */
export function snapshotOf(row: object): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) out[key] = null;
    else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (value instanceof Date) out[key] = value.toISOString();
    else out[key] = JSON.stringify(value);
  }
  return out;
}
