import { grossAmount, type Retenue } from "@/features/payment-requests/lib/retenue";

/** Nombre maximal de dossiers imprimés sur l'avoir (au-delà : mention « et n autres »). */
export const AVOIR_RETENUE_MAX_LINES = 22;

/** Coordonnées fiscales d'un prestataire, reprises sur son avoir (saisies une fois, réutilisées pour ses prochains avoirs). */
export interface ProviderFiscal {
  adresse: string;
  tel: string;
  rc: string;
  nif: string;
  /** Article d'imposition (facultatif). */
  ai: string;
}

/** Libellés des coordonnées obligatoires avant d'imprimer l'avoir. */
export const FISCAL_REQUIRED: ReadonlyArray<{ key: "adresse" | "rc" | "nif"; label: string }> = [
  { key: "adresse", label: "adresse" },
  { key: "rc", label: "numéro de registre du commerce (RC)" },
  { key: "nif", label: "NIF" },
];

/** Coordonnées obligatoires encore vides (libellés). Liste vide : l'avoir peut être imprimé. */
export function missingFiscal(fiscal: Partial<ProviderFiscal> | null | undefined): string[] {
  return FISCAL_REQUIRED.filter((item) => !(fiscal?.[item.key] ?? "").trim()).map((item) => item.label);
}

/** Clé de recherche stable d'un prestataire (insensible à la casse, aux accents et à la ponctuation). */
export function providerFiscalKey(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

/** Suivi d'un avoir sur retenue : créé automatiquement quand la retenue est enregistrée. */
export interface AvoirRetenueRecord {
  num: string;
  /** Date de création, `AAAA-MM-JJ`. */
  creeLe: string;
  creePar: string;
  /** a_envoyer : à envoyer au prestataire ; envoye : envoyé ; signe : exemplaire signé reçu. */
  statut: "a_envoyer" | "envoye" | "signe";
  /** Vrai quand la retenue a été retirée de la demande : l'avoir n'est plus à utiliser. */
  annule: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Lit l'avoir enregistré dans le champ libre `extra` d'une demande (lecture tolérante). */
export function readAvoirRetenue(extra: unknown): AvoirRetenueRecord | null {
  const raw = isRecord(extra) ? extra.avoirRetenue : null;
  if (!isRecord(raw) || typeof raw.num !== "string" || !raw.num) return null;
  const statut = raw.statut === "envoye" || raw.statut === "signe" ? raw.statut : "a_envoyer";
  return { num: raw.num, creeLe: typeof raw.creeLe === "string" ? raw.creeLe : "", creePar: typeof raw.creePar === "string" ? raw.creePar : "", statut, annule: raw.annule === true };
}

/** Lit les coordonnées d'un prestataire dans le registre (lecture tolérante). */
export function readProviderFiscal(registry: unknown, name: string): ProviderFiscal | null {
  const item = isRecord(registry) ? registry[providerFiscalKey(name)] : null;
  if (!isRecord(item)) return null;
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  return { adresse: text(item.adresse), tel: text(item.tel), rc: text(item.rc), nif: text(item.nif), ai: text(item.ai) };
}

/** Données de l'avoir à faire signer au prestataire à la suite d'une retenue sur sa demande de paiement. */
export interface AvoirRetenueData {
  /** Numéro de l'avoir, dérivé de la demande (ex. « AV-1231/2026AS »). */
  num: string;
  /** Coordonnées fiscales du prestataire (obligatoires avant impression). */
  fiscal: ProviderFiscal;
  /** Référence de la demande de paiement concernée. */
  demande: string;
  date: string | null;
  prestataire: string;
  adresse: string;
  lignes: Retenue["lignes"];
  /** Lignes non imprimées faute de place. */
  masquees: number;
  /** Note interne de la retenue : gardée pour l'écran, jamais imprimée sur l'avoir signé par le prestataire. */
  motif: string;
  /** Montant de l'avoir = total de la retenue (DA). */
  total: number;
  brut: number;
  net: number;
}

/**
 * Prépare l'avoir d'une retenue : le montant de l'avoir est exactement le total de la retenue, sans nouveau calcul.
 * Renvoie null si la demande n'a pas de retenue.
 */
export function buildAvoirRetenue(
  request: { ref: string; date: string | null; beneficiaire: string; adresse: string; montant: number; retenue: Retenue | null },
  fiscal: ProviderFiscal,
  creeLe?: string,
): AvoirRetenueData | null {
  const retenue = request.retenue;
  if (!retenue || retenue.lignes.length === 0) return null;
  return {
    num: `AV-${request.ref}`,
    fiscal,
    demande: request.ref,
    date: creeLe || request.date,
    prestataire: request.beneficiaire,
    adresse: fiscal.adresse || request.adresse,
    lignes: retenue.lignes.slice(0, AVOIR_RETENUE_MAX_LINES),
    masquees: Math.max(0, retenue.lignes.length - AVOIR_RETENUE_MAX_LINES),
    motif: retenue.motif,
    total: retenue.total,
    brut: grossAmount(request.montant, retenue),
    net: request.montant,
  };
}

/**
 * Avoir à enregistrer sur la demande après une modification : créé dès qu'il y a une retenue (numéro AV-<réf. de la demande>),
 * conservé tel quel si la retenue existe déjà (le statut d'envoi ne repart pas à zéro), marqué annulé si la retenue est retirée.
 * Renvoie null quand il n'y a ni retenue ni avoir à garder.
 */
export function nextAvoirRecord(existing: AvoirRetenueRecord | null, hasRetenue: boolean, ref: string, actorName: string, today: string): AvoirRetenueRecord | null {
  if (hasRetenue) return existing ? { ...existing, annule: false } : { num: `AV-${ref}`, creeLe: today, creePar: actorName, statut: "a_envoyer", annule: false };
  return existing ? { ...existing, annule: true } : null;
}

/** Avoir d'une demande et coordonnées fiscales du prestataire, pour la fiche de la demande. */
export interface AvoirRetenueInfo {
  avoir: AvoirRetenueRecord;
  fiscal: ProviderFiscal;
  /** Coordonnées obligatoires encore vides : tant que la liste n'est pas vide, l'impression est bloquée. */
  manquant: string[];
}
