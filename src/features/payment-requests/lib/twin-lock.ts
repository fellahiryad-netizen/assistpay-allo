import { beneficiaryKey } from "@/features/payment-requests/services/dp-import-parser";
import { upperPlain } from "@/utils/text";
import { formatDA, formatDate } from "@/utils/format";

/** Facture (ou ligne de demande) dont on vérifie qu'elle n'a pas déjà été réglée ou demandée. */
export interface TwinSubject {
  tiers: string;
  numero: string;
  montant: number;
  /** Identifiant de la facture elle-même (pour ne pas la comparer à elle-même). */
  ownId?: string;
  /** Références des demandes de paiement déjà liées à cette facture (ignorées dans la comparaison). */
  ownRefs?: readonly string[];
}

/** Facture fournisseur telle que le verrou la lit. */
export interface TwinInvoice {
  id: string;
  legacyId: string;
  tiers: string;
  numero: string;
  montant: number;
  status: "EN_ATTENTE" | "REGLE" | "ANNULE";
  /** Date du règlement (AAAA-MM-JJ), vide si inconnue. */
  dateOperation: string;
  paymentRefs: readonly string[];
}

/** Demande de paiement telle que le verrou la lit. */
export interface TwinRequest {
  ref: string;
  beneficiaire: string;
  montant: number;
  pieces: readonly string[];
  invoiceIds: readonly string[];
}

/** Doublon trouvé : une facture déjà réglée, une facture déjà en attente, ou une demande déjà établie. */
export interface Twin {
  kind: "reglee" | "facture" | "demande";
  ref: string;
  date: string;
}

/** Numéro de facture comparable : sans espaces, points ni préfixe « FACT », « FAC » ou « N ». */
export function invoiceNumberKey(numero: string): string {
  return upperPlain(numero).replace(/[^A-Z0-9]/g, "").replace(/^(FACTURE|FACT|FAC|N)+/, "");
}

const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;

function piecesNumber(piece: string): string {
  const match = piece.match(/N°\s*:?\s*(.*?)(?:\s+du\s+\d{1,2}\/\d{1,2}\/\d{4})?\s*$/i);
  return invoiceNumberKey(match?.[1] ?? piece);
}

/**
 * Cherche une facture identique (même prestataire, même numéro de facture, même montant) déjà réglée,
 * déjà en attente ou déjà demandée. Une facture sans numéro n'est jamais bloquée : on ne peut pas affirmer que c'est la même.
 * Une facture déjà réglée passe avant les autres.
 */
export function findTwin(subject: TwinSubject, invoices: readonly TwinInvoice[], requests: readonly TwinRequest[]): Twin | null {
  const key = invoiceNumberKey(subject.numero);
  const who = beneficiaryKey(subject.tiers);
  if (!key || !who) return null;
  const ownRefs = new Set(subject.ownRefs ?? []);
  const sameInvoices = invoices.filter(
    (other) =>
      other.status !== "ANNULE" &&
      other.id !== subject.ownId &&
      other.legacyId !== subject.ownId &&
      beneficiaryKey(other.tiers) === who &&
      invoiceNumberKey(other.numero) === key &&
      sameAmount(other.montant, subject.montant),
  );
  const paid = sameInvoices.find((other) => other.status === "REGLE");
  if (paid) return { kind: "reglee", ref: paid.paymentRefs[0] ?? paid.numero, date: paid.dateOperation };
  const waiting = sameInvoices[0];
  if (waiting) return { kind: "facture", ref: waiting.paymentRefs[0] ?? waiting.numero, date: "" };
  const request = requests.find(
    (other) =>
      !ownRefs.has(other.ref) &&
      !(subject.ownId && other.invoiceIds.includes(subject.ownId)) &&
      beneficiaryKey(other.beneficiaire) === who &&
      other.pieces.some((piece) => piecesNumber(piece) === key) &&
      (other.pieces.length > 1 || sameAmount(other.montant, subject.montant)),
  );
  return request ? { kind: "demande", ref: request.ref, date: "" } : null;
}

/** Message d'erreur affiché à la facturation quand le verrou bloque une demande de paiement. */
export function twinMessage(subject: TwinSubject, twin: Twin): string {
  const what = `la facture ${subject.numero} de ${subject.tiers} (${formatDA(subject.montant)})`;
  if (twin.kind === "reglee") {
    const when = twin.date ? ` le ${formatDate(twin.date)}` : "";
    return `Demande bloquée : ${what} est déjà réglée${when} (${twin.ref}). Confirmez avec la comptabilité avant de refaire une demande.`;
  }
  if (twin.kind === "demande") return `Demande bloquée : ${what} figure déjà dans la demande de paiement ${twin.ref}.`;
  return `Demande bloquée : ${what} existe déjà (${twin.ref}) et attend son règlement.`;
}

/** Message quand la facture à mettre en demande est elle-même déjà réglée. */
export function alreadySettledMessage(subject: TwinSubject, date: string): string {
  const when = date ? ` le ${formatDate(date)}` : "";
  return `Demande bloquée : la facture ${subject.numero || "sans n°"} de ${subject.tiers} (${formatDA(subject.montant)}) est déjà réglée${when}. Confirmez avec la comptabilité avant de refaire une demande.`;
}
