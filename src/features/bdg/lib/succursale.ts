/** Succursales CAAT connues (noms utilisés pour les fichiers par succursale). */
export const CAAT_SUCCURSALES: readonly string[] = ["ALGER I", "ALGER II", "ALGER III", "ORAN", "CONSTANTINE", "SETIF", "ANNABA", "TLEMCEN", "GHARDAIA"];

const tokens = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\.(XLSX|XLSM|XLS)$/i, "")
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

/**
 * Succursale lue dans le nom d'un fichier : la plus longue succursale connue dont les mots se suivent dans le nom
 * (« BDG ALGER II NOVEMBRE.xlsx » → « ALGER II », sans confondre avec « ALGER I »). Renvoie null si aucune ne correspond.
 */
export function detectSuccursale(fileName: string, known: readonly string[] = CAAT_SUCCURSALES): string | null {
  const words = tokens(fileName);
  let best: { name: string; length: number } | null = null;
  for (const name of known) {
    const wanted = tokens(name);
    if (wanted.length === 0) continue;
    for (let start = 0; start + wanted.length <= words.length; start += 1) {
      if (wanted.every((word, offset) => words[start + offset] === word) && (!best || wanted.length > best.length)) best = { name, length: wanted.length };
    }
  }
  return best ? best.name : null;
}
