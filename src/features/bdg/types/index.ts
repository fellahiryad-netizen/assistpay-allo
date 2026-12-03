/** Facture BDG avec sa répartition débours / frais de gestion. */
export interface BdgInvoiceDTO {
  id: string;
  numero: string;
  categorie: string;
  tiers: string;
  succursale: string;
  periode: string;
  libelle: string;
  status: "EN_ATTENTE" | "REGLE" | "ANNULE";
  montant: number;
  split: boolean;
  debours: number;
  frais: number;
  factureDebours: string;
  factureFrais: string;
  regDebours: string | null;
  regFrais: string | null;
  remaining: number;
  partial: boolean;
}

/** Indicateurs BDG. */
export interface BdgSummary {
  deboursDue: number;
  fraisDue: number;
  unsplitAmount: number;
  unsplitCount: number;
  partialCount: number;
}

/** Combinaison de parties de factures BDG qui donne le montant cherché. */
export interface BdgComboDTO {
  totalLabel: number;
  /** Toutes les parties viennent de la même succursale. */
  sameBranch: boolean;
  parts: Array<{ id: string; numero: string; part: "tout" | "debours" | "frais"; montant: number; succursale: string }>;
}

/** Aide à la recherche par montant : combinaisons et montants proches quand aucune facture ne porte exactement le montant. */
export interface BdgAmountHelp {
  combos: BdgComboDTO[];
  near: Array<{ id: string; numero: string; part: "tout" | "debours" | "frais"; montant: number; ecart: number }>;
}
