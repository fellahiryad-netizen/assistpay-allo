import { round2 } from "@/utils/amounts";
import { sameBeneficiaryStrict, upperPlain } from "@/utils/text";

/** Facture fournisseur en attente, réduite aux champs du contrôle. */
export interface PendingCheckInvoice {
  id: string;
  numero: string;
  tiers: string;
  montant: number;
  /** Date de facture `AAAA-MM-JJ`, ou null. */
  date: string | null;
}

/** Facture fournisseur déjà réglée (pour repérer les doublons). */
export interface SettledCheckInvoice {
  numero: string;
  tiers: string;
  montant: number;
}

/** Virement d'un lot validé vers un prestataire. */
export interface LotPayment {
  ref: string;
  name: string;
  montant: number;
  /** Date de validation du lot `AAAA-MM-JJ`. */
  date: string;
}

/** Débit du relevé bancaire. */
export interface BankDebit {
  libelle: string;
  montant: number;
  date: string;
}

/** Raison pour laquelle une facture en attente est suspecte. */
export type SuspectKind = "doublon" | "lot" | "releve";

/** Facture en attente qui semble déjà réglée ou saisie deux fois. */
export interface PendingSuspect {
  kind: SuspectKind;
  /** Numéros des factures en attente concernées. */
  numeros: string[];
  ids: string[];
  tiers: string;
  montant: number;
  /** Explication en français, affichée telle quelle. */
  detail: string;
}

const MAX_GROUP = 4;
const EPSILON = 0.01;

/** Sous-ensembles de 1 à `MAX_GROUP` factures dont la somme vaut `target` (le premier trouvé). */
function subsetSum(items: readonly PendingCheckInvoice[], target: number): PendingCheckInvoice[] | null {
  const walk = (start: number, left: number, picked: PendingCheckInvoice[]): PendingCheckInvoice[] | null => {
    if (picked.length > 0 && Math.abs(left) < EPSILON) return picked;
    if (picked.length >= MAX_GROUP) return null;
    for (let i = start; i < items.length; i += 1) {
      const item = items[i];
      if (!item || item.montant - left > EPSILON) continue;
      const found = walk(i + 1, round2(left - item.montant), [...picked, item]);
      if (found) return found;
    }
    return null;
  };
  return walk(0, round2(target), []);
}

/** Le libellé d'un débit du relevé nomme-t-il le prestataire (au moins deux mots de 4 lettres en commun) ? */
function bankNames(libelle: string, tiers: string): boolean {
  const words = (text: string): string[] => upperPlain(text).replace(/[^A-Z ]/g, " ").split(/\s+/).filter((word) => word.length >= 4 && !["VIREMENT", "EXECUTION", "ELECTRONIQUE", "FAVEUR", "SARL", "EURL"].includes(word));
  const right = words(tiers);
  const common = words(libelle).filter((word) => right.includes(word));
  /* Un seul mot commun suffit s'il est long (nom de famille) : le montant exact est exigé par ailleurs et la liste reste à vérifier. */
  return common.length >= 2 || common.some((word) => word.length >= 6);
}

/**
 * Contrôle des factures en attente. Trois signaux, du plus sûr au plus probable :
 * - doublon : des factures en attente d'un même prestataire dont le total est celui d'une facture déjà réglée
 *   (typiquement une facture groupée « BDG1 ET BDG2 » saisie ensuite en deux factures) ;
 * - lot : un virement d'un lot validé, au même prestataire, du montant exact, validé après la facture ;
 * - relevé : un débit du relevé au nom du prestataire, du montant exact, daté d'après la facture.
 * Une facture n'apparaît qu'une fois (premier signal trouvé). Rien n'est modifié : c'est une liste à vérifier.
 */
export function suspectPendingInvoices(pending: readonly PendingCheckInvoice[], settled: readonly SettledCheckInvoice[], lots: readonly LotPayment[], debits: readonly BankDebit[]): PendingSuspect[] {
  const out: PendingSuspect[] = [];
  const taken = new Set<string>();

  for (const done of settled) {
    if (done.montant <= 0) continue;
    const mine = pending.filter((item) => !taken.has(item.id) && sameBeneficiaryStrict(item.tiers, done.tiers));
    if (mine.length === 0) continue;
    const group = subsetSum(mine, done.montant);
    if (!group) continue;
    group.forEach((item) => taken.add(item.id));
    out.push({
      kind: "doublon",
      numeros: group.map((item) => item.numero),
      ids: group.map((item) => item.id),
      tiers: done.tiers,
      montant: round2(done.montant),
      detail: `Total identique à la facture déjà réglée ${done.numero || "sans numéro"} : probablement la même facture saisie deux fois.`,
    });
  }

  for (const item of pending) {
    if (taken.has(item.id) || item.montant <= 0) continue;
    const lot = lots.find((entry) => Math.abs(entry.montant - item.montant) < EPSILON && (!item.date || entry.date >= item.date) && sameBeneficiaryStrict(entry.name, item.tiers));
    if (lot) {
      taken.add(item.id);
      out.push({ kind: "lot", numeros: [item.numero], ids: [item.id], tiers: item.tiers, montant: round2(item.montant), detail: `Même montant payé à ce prestataire dans le lot ${lot.ref} (validé le ${lot.date}).` });
      continue;
    }
    const debit = debits.find((entry) => Math.abs(entry.montant - item.montant) < EPSILON && (!item.date || entry.date >= item.date) && bankNames(entry.libelle, item.tiers));
    if (debit) {
      taken.add(item.id);
      out.push({ kind: "releve", numeros: [item.numero], ids: [item.id], tiers: item.tiers, montant: round2(item.montant), detail: `Débit du même montant au nom du prestataire sur le relevé du ${debit.date}.` });
    }
  }
  return out;
}
