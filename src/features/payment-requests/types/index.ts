import type { Retenue } from "@/features/payment-requests/lib/retenue";

/** Produits d'une demande de paiement (cases du modèle papier). */
export const DP_PRODUCTS = ["Assistance routière", "BDG", "Tiers payant", "Autre"] as const;
export type DpProduct = (typeof DP_PRODUCTS)[number];

/** Modes de règlement d'une demande (codes de l'ancienne version). */
export const DP_MODES = ["VIRMT", "CHEQUE"] as const;
export type DpMode = (typeof DP_MODES)[number];

/** Statuts : à valider (créée automatiquement), émise (validée / importée). */
export const DP_STATUSES = ["a_valider", "emise"] as const;
export type DpStatus = (typeof DP_STATUSES)[number];

/** État de paiement déduit des factures reliées. */
export type DpPaymentState = "payee" | "partielle" | "non_payee" | "non_reliee";

/** Demande de paiement telle qu'affichée. */
export interface PaymentRequestDTO {
  id: string;
  num: number;
  ref: string;
  date: string | null;
  beneficiaire: string;
  adresse: string;
  montant: number;
  nature: string;
  mode: string;
  produit: string;
  status: string;
  source: string;
  pieces: string[];
  archived: boolean;
  invoiceIds: string[];
  payment: { state: DpPaymentState; label: string; invoices: Array<{ id: string; label: string; status: string }> };
  transferSent: string | null;
  createdBy: string;
  /** Rattachement d'un remboursement client (compagnie, succursale) ; null pour une autre nature de dépense. */
  remboursement: { compagnie: string; succursale: string; agence?: string } | null;
  /** Remboursement dont la compagnie (ou la succursale) reste à choisir : à signaler en rouge. */
  remboursementIncomplet: boolean;
  /** Mois payés d'une facture d'opérateur télécom ; null si non saisis ou si le bénéficiaire n'est pas un opérateur. */
  telecom: { periode: string; periodeFin: string; ligne: string } | null;
  /** Trop-versé déduit du prestataire (dossiers à tort) ; `montant` est alors le net à payer. Null sans retenue. */
  retenue: Retenue | null;
}

/** Facture fournisseur proposée pour une demande. */
export interface DpInvoiceOption {
  id: string;
  label: string;
  tiers: string;
  montant: number;
  dateFacture: string | null;
  linkedRef: string | null;
}

/** Demande lue dans un fichier Excel de demandes de paiement. */
export interface ImportedRequest {
  num: number;
  ref: string;
  beneficiaire: string;
  adresse: string;
  montant: number;
  nature: string;
  mode: string;
  produit: string;
  produitDeduit: boolean;
  pieces: string[];
  factures: Array<{ n: string; d: string }>;
}

/** Plan d'import (avant application). */
export interface DpImportPlan {
  sheets: number;
  add: ImportedRequest[];
  update: Array<{ id: string; ref: string; request: ImportedRequest }>;
  unchanged: number;
  deduced: number;
  unknownProduct: number;
}

/** Demande résumée pour le choix d'impression multiple. */
export interface DpPrintableDTO {
  id: string;
  ref: string;
  date: string | null;
  beneficiaire: string;
  montant: number;
  produit: string;
  mode: string;
  /** « a_valider » ou statut validé. */
  status: string;
  paymentState: DpPaymentState;
  paymentLabel: string;
}
