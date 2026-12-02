import { upperPlain } from "@/utils/text";

/** Mots (3 lettres et plus) du nom d'un bénéficiaire. */
function wordsOf(name: string): string[] {
  return upperPlain(name)
    .split(/[^A-Z0-9]+/)
    .filter((word) => word.length >= 3);
}

/**
 * Personnes déjà payées en frais de mission dans l'onglet RH : un virement du relevé à leur nom est de la paie (RH),
 * jamais le règlement d'une facture fournisseur. Chaque entrée est la liste des mots de leur nom (au moins deux mots).
 */
export function missionPeople(beneficiaires: readonly string[]): string[][] {
  const seen = new Set<string>();
  const people: string[][] = [];
  for (const name of beneficiaires) {
    const words = wordsOf(name);
    const key = [...words].sort().join(" ");
    if (words.length < 2 || seen.has(key)) continue;
    seen.add(key);
    people.push(words);
  }
  return people;
}

/** Le libellé du relevé cite-t-il tous les mots du nom d'une de ces personnes ? */
export function namesMissionPerson(libelle: string, people: readonly string[][]): boolean {
  const text = upperPlain(libelle);
  return people.some((words) => words.every((word) => text.includes(word)));
}
