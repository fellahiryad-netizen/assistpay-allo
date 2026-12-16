/** Contenu utile d'une « Liste des transactions » envoyée par la banque d'un payeur (virement groupé). */
export interface BankTransferList {
  /** Nom du donneur d'ordre (le payeur), s'il est lisible. */
  payeur: string;
  /** Date d'exécution, au format AAAA-MM-JJ, si elle est lisible. */
  date: string | null;
  /** Référence client du virement groupé (ex. « honoraires »). */
  reference: string;
  /** Montant total annoncé par la banque. */
  total: number;
  /** Nombre de transactions annoncé par la banque (0 si non lisible). */
  count: number;
  /** Montant de chaque virement de la liste, dans l'ordre du document. */
  montants: number[];
  /** Points à vérifier (total différent de la somme, nombre de lignes différent…). */
  warnings: string[];
}

const AMOUNT = /(\d{1,3}(?:[   ]\d{3})*,\d{2})\s*(?:DZD|DA)\b/g;

function toNumber(text: string): number {
  return Number(text.replace(/[\s  ]/g, "").replace(",", "."));
}

/**
 * Lit le texte extrait d'un PDF « Liste des transactions » (virement groupé) : payeur, date, référence, total et montant de chaque
 * virement. Renvoie null si le document ne ressemble pas à une liste de virements.
 */
export function parseBankTransferList(text: string): BankTransferList | null {
  const flat = text.replace(/\r/g, "");
  const marked = flat.search(/LISTE DES TRANSACTIONS/);
  const cut = marked >= 0 ? marked : flat.search(/ID de transaction/i);
  if (cut < 0) return null;
  const head = flat.slice(0, cut);
  const body = flat.slice(cut);
  /* Selon l'outil d'extraction, « Montant » et sa valeur sont sur la même ligne ou séparés : à défaut, le premier montant en DZD avant la liste est le total. */
  const totalMatch = /Montant[^\S\n]+(\d{1,3}(?:[   ]\d{3})*,\d{2})\s*DZD/i.exec(head) ?? new RegExp(AMOUNT.source).exec(head);
  if (!totalMatch?.[1]) return null;
  const total = toNumber(totalMatch[1]);
  const montants = [...body.matchAll(AMOUNT)].map((match) => toNumber(match[1] ?? "")).filter((value) => value > 0);
  if (montants.length === 0) return null;
  const count = Number(/Transactions[^\S\n]+(\d+)/i.exec(head)?.[1] ?? 0);
  const dateMatch = /Date d['’]ex[ée]cution[^\S\n]+(\d{2})\/(\d{2})\/(\d{4})/i.exec(head);
  const payeur = /Nom du compte[^\S\n]+(.+)/i.exec(head)?.[1]?.trim() ?? /DONNEUR D['’]ORDRE\s+Nom[^\S\n]+(.+)/i.exec(head)?.[1]?.trim() ?? "";
  const payeurOk = /^(du|de|d')\s/i.test(payeur) ? "" : payeur;
  const reference = /R[ée]f[ée]rence client[^\S\n]+(.+)/i.exec(head)?.[1]?.trim() ?? "";
  const warnings: string[] = [];
  const sum = Math.round(montants.reduce((acc, value) => acc + value, 0) * 100) / 100;
  if (Math.abs(sum - total) > 0.02) warnings.push(`La somme des virements lus (${sum.toFixed(2)}) ne correspond pas au total de la banque (${total.toFixed(2)}).`);
  if (count > 0 && count !== montants.length) warnings.push(`La banque annonce ${count} transaction(s), ${montants.length} montant(s) lu(s).`);
  return { payeur: payeurOk, date: dateMatch ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}` : null, reference, total, count, montants, warnings };
}
