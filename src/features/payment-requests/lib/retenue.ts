import { round2 } from "@/utils/amounts";

/** Un dossier payé à tort au prestataire, dont le montant est déduit de la demande. */
export interface RetenueLine {
  /** Numéro du dossier (ex. « A147308 »). */
  dossier: string;
  /** Numéro de l'ancienne facture du prestataire dans laquelle figure ce dossier (chaîne vide si inconnu). */
  facture: string;
  /** Date de l'intervention ou du paiement à tort, `AAAA-MM-JJ`, ou chaîne vide. */
  date: string;
  /** Montant versé en trop pour ce dossier (DA, positif). */
  montant: number;
}

/** Retenue appliquée sur une demande de paiement (trop-versé à un prestataire). */
export interface Retenue {
  lignes: RetenueLine[];
  /** Phrase d'explication facultative, imprimée sous la liste. */
  motif: string;
  /** Total des lignes (DA). */
  total: number;
}

/** Total des lignes de retenue, arrondi à deux décimales. */
export function retenueTotal(lignes: ReadonlyArray<Pick<RetenueLine, "montant">>): number {
  return round2(lignes.reduce((sum, line) => sum + (Number.isFinite(line.montant) ? line.montant : 0), 0));
}

/** Montant brut d'une demande : le net à payer augmenté de la retenue. */
export function grossAmount(net: number, retenue: Pick<Retenue, "total"> | null): number {
  return round2(net + (retenue?.total ?? 0));
}

/** Net à payer : brut moins retenue (jamais négatif). */
export function netAmount(gross: number, lignes: ReadonlyArray<Pick<RetenueLine, "montant">>): number {
  return Math.max(0, round2(gross - retenueTotal(lignes)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Lit la retenue d'une demande dans son champ libre `extra` (lecture tolérante : une valeur mal formée est ignorée).
 * Renvoie null s'il n'y a aucune ligne valable.
 */
export function readRetenue(extra: unknown): Retenue | null {
  const raw = isRecord(extra) ? extra.retenue : null;
  if (!isRecord(raw) || !Array.isArray(raw.lignes)) return null;
  const lignes: RetenueLine[] = [];
  for (const item of raw.lignes) {
    if (!isRecord(item)) continue;
    const montant = typeof item.montant === "number" ? item.montant : Number(item.montant);
    if (!Number.isFinite(montant) || montant <= 0) continue;
    lignes.push({ dossier: typeof item.dossier === "string" ? item.dossier : "", facture: typeof item.facture === "string" ? item.facture : "", date: typeof item.date === "string" ? item.date : "", montant: round2(montant) });
  }
  if (lignes.length === 0) return null;
  return { lignes, motif: typeof raw.motif === "string" ? raw.motif : "", total: retenueTotal(lignes) };
}
