import { BDG_FRAIS_DOSSIER } from "@/features/billing/config";

const TVA = 0.19;
const r2 = (value: number): number => Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;

/** Montants d'une facture BDG scindée : débours et frais de gestion (HT, TVA, TTC) et total des 2 factures. */
export interface BdgSplitAmounts {
  /** Nombre de dossiers facturés en frais de gestion. */
  dossiers: number;
  deboursTTC: number;
  deboursHT: number;
  fraisHT: number;
  fraisTVA: number;
  fraisTTC: number;
  total: number;
}

/** Frais de gestion d'un nombre de dossiers : dossiers × 800 DA HT, puis TVA 19 % et TTC. */
export function fraisFromDossiers(dossiers: number): { ht: number; tva: number; ttc: number } {
  const ht = r2(dossiers * BDG_FRAIS_DOSSIER);
  const tva = r2(ht * TVA);
  return { ht, tva, ttc: r2(ht + tva) };
}

/** Débours TTC saisis + nombre de dossiers : montants de chaque facture et total recalculé. */
export function bdgSplitAmounts(deboursTTC: number, dossiers: number): BdgSplitAmounts {
  const frais = fraisFromDossiers(dossiers);
  const deb = r2(deboursTTC);
  return { dossiers, deboursTTC: deb, deboursHT: r2(deb / (1 + TVA)), fraisHT: frais.ht, fraisTVA: frais.tva, fraisTTC: frais.ttc, total: r2(deb + frais.ttc) };
}

/** Nombre de dossiers déduit d'un frais TTC existant (frais ÷ 1,19 ÷ 800), ou null si le montant n'est pas un multiple exact. */
export function dossiersFromFrais(fraisTTC: number): number | null {
  if (!(fraisTTC > 0)) return null;
  const n = Math.round(fraisTTC / (1 + TVA) / BDG_FRAIS_DOSSIER);
  return n > 0 && fraisFromDossiers(n).ttc === r2(fraisTTC) ? n : null;
}

/** Contrôle : les frais de gestion ne peuvent jamais dépasser les débours. Renvoie le message d'erreur, ou null. */
export function bdgSplitProblem(amounts: BdgSplitAmounts): string | null {
  if (amounts.deboursTTC <= 0) return "Indiquez le montant des débours.";
  if (!Number.isInteger(amounts.dossiers) || amounts.dossiers < 0) return "Le nombre de dossiers doit être un nombre entier.";
  if (amounts.fraisTTC > amounts.deboursTTC) return `Les frais de gestion (${amounts.fraisTTC.toFixed(2)} DA) ne peuvent pas dépasser les débours (${amounts.deboursTTC.toFixed(2)} DA).`;
  return null;
}
