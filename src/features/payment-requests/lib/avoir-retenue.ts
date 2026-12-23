import { grossAmount, type Retenue } from "@/features/payment-requests/lib/retenue";

/** Nombre maximal de dossiers imprimés sur l'avoir (au-delà : mention « et n autres »). */
export const AVOIR_RETENUE_MAX_LINES = 22;

/** Données de l'avoir à faire signer au prestataire à la suite d'une retenue sur sa demande de paiement. */
export interface AvoirRetenueData {
  /** Numéro de l'avoir, dérivé de la demande (ex. « AV-1231/2026AS »). */
  num: string;
  /** Référence de la demande de paiement concernée. */
  demande: string;
  date: string | null;
  prestataire: string;
  adresse: string;
  lignes: Retenue["lignes"];
  /** Lignes non imprimées faute de place. */
  masquees: number;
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
export function buildAvoirRetenue(request: { ref: string; date: string | null; beneficiaire: string; adresse: string; montant: number; retenue: Retenue | null }): AvoirRetenueData | null {
  const retenue = request.retenue;
  if (!retenue || retenue.lignes.length === 0) return null;
  return {
    num: `AV-${request.ref}`,
    demande: request.ref,
    date: request.date,
    prestataire: request.beneficiaire,
    adresse: request.adresse,
    lignes: retenue.lignes.slice(0, AVOIR_RETENUE_MAX_LINES),
    masquees: Math.max(0, retenue.lignes.length - AVOIR_RETENUE_MAX_LINES),
    motif: retenue.motif,
    total: retenue.total,
    brut: grossAmount(request.montant, retenue),
    net: request.montant,
  };
}
