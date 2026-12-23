import type { SensKey } from "@/features/invoices/types";

/** Statuts d'une ligne de relevé (enum Prisma `StatementStatus`). */
export const STATEMENT_STATUS_KEYS = ["A_TRAITER", "RAPPROCHE", "DEJA", "IGNORE", "AJOUTE"] as const;
export type StatementStatusKey = (typeof STATEMENT_STATUS_KEYS)[number];

export const STATEMENT_STATUS_LABELS: Readonly<Record<StatementStatusKey, string>> = {
  A_TRAITER: "À traiter",
  RAPPROCHE: "Rapproché",
  DEJA: "Déjà enregistré",
  IGNORE: "Ignoré",
  AJOUTE: "Ajouté au suivi",
};

/** Mode de paiement détecté dans le libellé bancaire (codes de l'ancienne version). */
export type BankPaymentType = "CHEQUE" | "VIRMT" | "VRSMT" | "";

/** Ligne lue dans le fichier de la banque. */
export interface ParsedLine {
  /** Identifiant stable calculé sur la date, le sens, le montant et le libellé (même calcul que l'ancienne version). */
  key: string;
  date: string;
  libelle: string;
  montant: number;
  sens: SensKey;
  type: BankPaymentType;
  numero: string;
}

/** Correspondance des colonnes du fichier (index de colonne, -1 = absente). */
export interface ColumnMapping {
  date: number;
  libelle: number;
  ref: number;
  credit: number;
  debit: number;
  montant: number;
}

/** Aperçu d'un fichier avant analyse. */
export interface StatementPreview {
  fileName: string;
  headerRow: number;
  headers: string[];
  mapping: ColumnMapping;
  sample: string[][];
  rowCount: number;
}

/** Partie de facture proposée pour un paiement. */
export interface ProposalItem {
  invoiceId: string;
  legacyId: string;
  part: "tout" | "debours" | "frais";
  amount: number;
  label: string;
}

/** Niveau de confiance d'une proposition. */
export type Confidence = "sur" | "probable" | "verifier";

/** Paiement du relevé rapproché automatiquement de facture(s) en attente : à valider. */
export interface Proposal {
  line: ParsedLine;
  items: ProposalItem[];
  alternatives: ProposalItem[];
  confidence: Confidence;
  /** Fichier de virements reconnu pour ce débit, le cas échéant. */
  transferRef: string | null;
}

/** Paiement déjà présent dans le suivi (facture déjà réglée). */
export interface RecordedMatch {
  line: ParsedLine;
  labels: string[];
}

/** Résultat d'une analyse de relevé. */
export interface StatementAnalysis {
  total: number;
  proposals: Proposal[];
  recorded: RecordedMatch[];
  todo: ParsedLine[];
  alreadyImported: number;
  /** Frais bancaires du fichier : nombre, total, et nombre de frais nouvellement enregistrés dans la rubrique « Frais bancaires ». */
  bankFees: { count: number; amount: number; stored: number };
  payrollLines: number;
  /** Lignes jamais vues (clés distinctes absentes de la base) et lignes identiques regroupées sous une même clé (même date, sens, montant et libellé). */
  freshness?: { brandNew: number; grouped: number };
  /** Trésorerie : issue de l'enregistrement du solde « Solde FIN AU » de ce fichier (absente pour un relevé revérifié sans fichier). */
  balance?: { status: "enregistre" | "ignore" | "refuse"; reason: "structure" | "ancien" | "compte" | "incoherent" | null; message: string; amount: number | null; date: string | null; rows: number | null };
}

/** Ligne de relevé enregistrée. */
export interface StatementLineDTO {
  id: string;
  legacyId: string;
  date: string;
  libelle: string;
  montant: number;
  sens: SensKey;
  type: string;
  numero: string;
  status: StatementStatusKey;
  invoiceRefs: string[];
  importedAt: string;
  /** Doublon probable : même montant et libellé à moins de 20 jours. */
  twinDate: string | null;
  /** Motif d'une ligne ignorée (vide sinon). */
  motif: string;
  /** Envoi de virements reconnu (débit global). */
  transfer: { id: string; ref: string; produit: string; nb: number; mois: string } | null;
  /** Ligne paie (salaires, CNAS, impôts) probable. */
  payroll: boolean;
  /** Virement cumulé : factures réglées par cette ligne (au moins deux), sinon null. */
  cumul: Array<{ numero: string; tiers: string; montant: number }> | null;
  /** Écart entre ce que les factures rattachées ont reçu de cette ligne et son montant (null : rien à signaler ou contrôle impossible). */
  gap: { attached: number; diff: number; reasons: string[] } | null;
}

/** Facture proposée lors d'une affectation manuelle. */
export interface AssignCandidate {
  invoiceId: string;
  label: string;
  amount: number;
  part: "tout" | "debours" | "frais";
  /** Partenaire de la facture (CAAT, CAAR, GAM, TRUST, MLA) ou « AUTRE ». */
  partenaire: "CAAT" | "CAAR" | "GAM" | "TRUST" | "MLA" | "AUTRE";
  /** Produit de la facture : « BDG » (bris de glace, débours et frais) ou « Assistance ». */
  produit: "Assistance" | "BDG";
  /** Succursale de la facture en majuscules sans accent (Ghardaïa est rangée sous « SUD »), vide si inconnue. */
  branche: string;
  exact: boolean;
  /** Règlement déjà enregistré dans le suivi : on relie seulement la ligne, la facture ne change pas. */
  paid: boolean;
}

/** Un frais bancaire enregistré (rubrique « Frais bancaires »). */
export interface BankFeeDTO {
  id: string;
  date: string;
  libelle: string;
  montant: number;
  numero: string;
}
