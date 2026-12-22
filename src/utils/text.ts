/** Normalise un texte pour la recherche : minuscules, sans accents, espaces réduits. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Majuscules sans accents (comparaisons de libellés bancaires, noms de prestataires). */
export function upperPlain(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
}

/** Garde seulement lettres et chiffres, en majuscules. */
export function alnumKey(value: string): string {
  return upperPlain(value).replace(/[^A-Z0-9]/g, "");
}

const NAME_STOP = new Set(["EURL", "SARL", "SNC", "ETS", "SPA", "STE", "EI", "ET", "DE", "DU", "EL", "LA", "LE", "SOCIETE", "ENTREPRISE"]);

/** Mots significatifs d'un nom (sans formes juridiques ni articles). */
export function nameTokens(value: string): string[] {
  return upperPlain(value)
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1 && !NAME_STOP.has(token));
}

/** Similarité de deux noms : part des mots du nom le plus court retrouvés dans l'autre (0 à 1). */
export function nameSimilarity(a: string, b: string): number {
  const left = new Set(nameTokens(a));
  const right = new Set(nameTokens(b));
  if (left.size === 0 || right.size === 0) return 0;
  let common = 0;
  left.forEach((token) => {
    if (right.has(token)) common += 1;
  });
  return common / Math.min(left.size, right.size);
}

/** Même bénéficiaire probable (règle reprise de l'ancienne version : inclusion, préfixe ou deux mots communs). */
export function sameBeneficiary(a: string, b: string): boolean {
  const clean = (text: string): string =>
    upperPlain(text)
      .replace(/\b(SARL|EURL|SPA|SNC|ETS|EI|MI SOFT)\b/g, " ")
      .replace(/\(.*?\)/g, " ")
      .replace(/[^A-Z ]/g, " ")
      .trim();
  const left = clean(a);
  const right = clean(b);
  const x = left.replace(/ /g, "");
  const y = right.replace(/ /g, "");
  if (x.length < 4 || y.length < 4) return false;
  if (x === y || x.includes(y) || y.includes(x) || x.slice(0, 10) === y.slice(0, 10)) return true;
  const wordsA = left.split(/\s+/).filter((word) => word.length >= 4);
  const wordsB = right.split(/\s+/).filter((word) => word.length >= 4);
  const firstA = wordsA[0];
  if (firstA && firstA === wordsB[0] && firstA.length >= 5) return true;
  return wordsA.filter((word) => wordsB.includes(word)).length >= 2;
}

/**
 * Même bénéficiaire, version stricte pour les opérations qui touchent à l'argent (affecter un virement déjà fait à une facture en attente).
 * Deux noms sont les mêmes si tous les mots de l'un se retrouvent dans l'autre (au moins deux mots, ou noms identiques), ou s'ils ne
 * diffèrent que d'une lettre sur un nom long (faute de frappe). Un prénom ou un nom de famille en commun ne suffit pas :
 * « SAKHRI AHMED » n'est pas « SAKHRI LARNANE MOHAMED », « EURL NABIL » n'est pas « MENELLA NABILA SOUAD ».
 */
export function sameBeneficiaryStrict(a: string, b: string): boolean {
  const left = nameTokens(a);
  const right = nameTokens(b);
  if (left.length === 0 || right.length === 0) return false;
  const setLeft = new Set(left);
  const setRight = new Set(right);
  const [small, large] = setLeft.size <= setRight.size ? [setLeft, setRight] : [setRight, setLeft];
  const included = [...small].every((token) => large.has(token));
  if (included && (small.size >= 2 || small.size === large.size)) return true;
  // Faute de frappe : une seule lettre d'écart, et seulement sur un nom long (« BENALI KARIM » n'est pas « BENALI KARIMA »).
  const x = left.join("");
  const y = right.join("");
  return x.length >= 14 && y.length >= 14 && oneEditApart(x, y);
}

/** Les deux textes diffèrent-ils d'au plus une lettre (remplacée, ajoutée ou retirée) ? */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
