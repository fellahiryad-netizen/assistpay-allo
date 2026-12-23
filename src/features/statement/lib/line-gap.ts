import { round2 } from "@/utils/amounts";

/** Tolérance de comparaison (DA), la même que celle du rapprochement. */
export const GAP_TOLERANCE = 0.5;

/** Règlement noté sur une facture (virement, chèque, retenue…). */
export interface GapPayment {
  date?: string;
  type?: string;
  numero?: string;
  montant: number;
}

/** Facture rattachée à une ligne du relevé, réduite à ce qu'il faut pour le contrôle. */
export interface GapInvoice {
  status: string;
  montant: number;
  debours: number;
  frais: number;
  paiements: GapPayment[];
}

/** Rattachement d'une ligne à une facture (ou à une partie de facture). */
export interface GapRef {
  part: "tout" | "debours" | "frais";
  /** Facture introuvable : le rattachement pointe dans le vide. */
  invoice: GapInvoice | null;
}

/** Résultat du contrôle d'une ligne : `null` si rien à signaler ou si le contrôle est impossible. */
export interface LineGap {
  /** Somme de ce que les factures rattachées déclarent avoir reçu de cette ligne. */
  attached: number;
  /** `attached` moins le montant de la ligne. */
  diff: number;
  reasons: string[];
}

/** Facture BDG : débours et frais payés séparément (logique voulue, le règlement en deux temps n'est pas un écart). */
const isSplit = (invoice: GapInvoice): boolean => invoice.debours > 0 && invoice.frais > 0;

const key = (text: string | undefined): string => (text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Part d'une facture réglée par la ligne ; `null` si on ne peut pas l'attribuer sans deviner. */
function amountFrom(ref: GapRef, line: { libelle: string; numero: string; date: string }): number | null {
  const invoice = ref.invoice;
  if (!invoice) return 0;
  if (ref.part === "debours") return invoice.debours;
  if (ref.part === "frais") return invoice.frais;
  // Facture BDG (débours + frais) réglée en deux temps : tant qu'elle n'est pas soldée, la part payée par cette ligne n'est pas attribuable sans deviner.
  if (isSplit(invoice) && invoice.status === "EN_ATTENTE") return null;
  if (invoice.paiements.length === 0) return invoice.status === "REGLE" ? invoice.montant : 0;
  const names = new Set([key(line.libelle), key(line.numero)].filter((value) => value !== ""));
  const byNumber = invoice.paiements.filter((payment) => names.has(key(payment.numero)));
  if (byNumber.length > 0) return round2(byNumber.reduce((sum, payment) => sum + payment.montant, 0));
  const unnamed = invoice.paiements.filter((payment) => key(payment.numero) === "");
  const byDate = unnamed.filter((payment) => payment.date === line.date);
  return unnamed.length === invoice.paiements.length && byDate.length > 0 ? round2(byDate.reduce((sum, payment) => sum + payment.montant, 0)) : null;
}

/**
 * Contrôle d'une ligne rapprochée : ce que les factures rattachées ont réellement reçu de cette ligne (leurs paiements notés, retenues exclues)
 * doit égaler le montant de la ligne. Signale aussi une facture introuvable, annulée ou encore en attente. Ne devine jamais : si un paiement
 * ne peut pas être attribué à cette ligne, le contrôle de montant est ignoré.
 */
export function lineGap(line: { libelle: string; numero: string; date: string; montant: number }, refs: readonly GapRef[]): LineGap | null {
  if (refs.length === 0) return null;
  const reasons: string[] = [];
  let attached = 0;
  let unknown = false;
  for (const ref of refs) {
    if (!ref.invoice) {
      reasons.push("une facture rattachée n'existe plus");
      continue;
    }
    if (ref.invoice.status === "ANNULE") reasons.push("une facture rattachée est annulée");
    if (ref.invoice.status === "EN_ATTENTE" && ref.invoice.paiements.length === 0 && ref.part === "tout" && !isSplit(ref.invoice)) reasons.push("une facture rattachée est encore en attente");
    const amount = amountFrom(ref, line);
    if (amount === null) unknown = true;
    else attached = round2(attached + amount);
  }
  const diff = round2(attached - line.montant);
  // La banque arrondit chaque virement au dinar : une facture en « ,50 » peut laisser jusqu'à 0,50 DA d'écart (plafonné à 10 DA par ligne).
  const tolerance = Math.min(10, Math.max(GAP_TOLERANCE, GAP_TOLERANCE * refs.length));
  if (!unknown && Math.abs(diff) > tolerance) reasons.push(diff > 0 ? "les factures rattachées dépassent la ligne" : "les factures rattachées ne couvrent pas toute la ligne");
  return reasons.length > 0 ? { attached, diff: unknown ? 0 : diff, reasons: [...new Set(reasons)] } : null;
}
