import { upperPlain } from "@/utils/text";

/** Partenaire payeur d'un virement reçu. « AUTRE » regroupe les factures qui ne sont pas d'un des cinq partenaires. */
export type PartnerKey = "CAAT" | "CAAR" | "GAM" | "TRUST" | "MLA" | "AUTRE";

/** Produit facturé au partenaire : l'assistance (honoraires, avances) ou le bris de glace (débours et frais de gestion). */
export type ProductKey = "Assistance" | "BDG";

/** Une succursale proposée dans la fenêtre d'affectation. */
export interface BranchChoice {
  /** Valeur transmise (nom de la succursale, comme dans le tableau CAAT). */
  value: string;
  label: string;
}

/** Ce qu'on peut choisir pour un partenaire : ses succursales (s'il en a) et ses produits. */
export interface PartnerConfig {
  key: PartnerKey;
  label: string;
  branches: readonly BranchChoice[];
  products: readonly ProductKey[];
}

/** Les neuf succursales de la CAAT (Ghardaïa est la succursale « Sud »). */
const CAAT_BRANCHES: readonly BranchChoice[] = [
  { value: "Alger I", label: "Alger I" },
  { value: "Alger II", label: "Alger II" },
  { value: "Alger III", label: "Alger III" },
  { value: "Annaba", label: "Annaba" },
  { value: "Constantine", label: "Constantine" },
  { value: "Oran", label: "Oran" },
  { value: "Sétif", label: "Sétif" },
  { value: "Sud", label: "Sud (Ghardaïa)" },
  { value: "Tlemcen", label: "Tlemcen" },
];

const CAAR_BRANCHES: readonly BranchChoice[] = [
  { value: "Cheraga", label: "Chéraga" },
  { value: "Bouzareah", label: "Bouzaréah" },
  { value: "Constantine", label: "Constantine" },
  { value: "Annaba", label: "Annaba" },
  { value: "Oran", label: "Oran" },
];

/**
 * Parcours d'affectation d'un virement reçu : le partenaire d'abord ; une succursale seulement pour la CAAT et la CAAR ;
 * le choix Assistance ou BDG pour la CAAT, la GAM et TRUST (MLA et CAAR n'ont pas de BDG).
 */
export const PARTNERS: readonly PartnerConfig[] = [
  { key: "CAAT", label: "CAAT", branches: CAAT_BRANCHES, products: ["Assistance", "BDG"] },
  { key: "CAAR", label: "CAAR", branches: CAAR_BRANCHES, products: ["Assistance"] },
  { key: "GAM", label: "GAM", branches: [], products: ["Assistance", "BDG"] },
  { key: "TRUST", label: "TRUST", branches: [], products: ["Assistance", "BDG"] },
  { key: "MLA", label: "MLA", branches: [], products: ["Assistance"] },
  { key: "AUTRE", label: "Autre", branches: [], products: [] },
];

const CATEGORIES: ReadonlyArray<[PartnerKey, readonly string[]]> = [
  ["CAAT", ["CAAT", "BDG CAAT", "FRAI GESTION BDG", "FRAIS DE GESTION BDG"]],
  ["GAM", ["GAM", "GAM BDG", "HONORAIRE GAM", "REFACTURATION GAM"]],
  ["TRUST", ["TRUST", "TRUST BDG", "TRUST ASSURANCE"]],
  ["MLA", ["MLA"]],
  ["CAAR", ["CAAR"]],
];

/** Partenaire d'une facture, d'après sa catégorie (« AUTRE » si elle n'est pas d'un des cinq). */
export function partnerOfCategory(categorie: string): PartnerKey {
  const text = upperPlain(categorie).trim();
  for (const [key, list] of CATEGORIES) if (list.includes(text)) return key;
  return "AUTRE";
}

/** Produit d'une facture : BDG si la catégorie le dit, sinon assistance. */
export function productOfCategory(categorie: string): ProductKey {
  return /BDG/.test(upperPlain(categorie)) ? "BDG" : "Assistance";
}

/** Partenaire cité dans le libellé du relevé, ou `null` si le libellé n'en désigne aucun. */
export function guessPartner(libelle: string): PartnerKey | null {
  const text = upperPlain(libelle);
  if (/MAGHREB LEASING|\bMLA\b/.test(text)) return "MLA";
  if (/GENERALE ASSURANCE|\bGAM\b/.test(text)) return "GAM";
  if (/TRUST/.test(text)) return "TRUST";
  if (/\bCAAR\b|REASSURANCE/.test(text)) return "CAAR";
  if (/\bCAAT\b|COMPAGNIE ALGERIENNE/.test(text)) return "CAAT";
  return null;
}

/** Clé de comparaison d'une succursale : majuscules sans accent, Ghardaïa rangée sous « SUD ». */
export function branchKey(name: string): string {
  const key = upperPlain(name).replace(/\s+/g, " ").trim();
  return key === "GHARDAIA" ? "SUD" : key;
}

/** La succursale d'une facture est-elle celle choisie ? (« CHERAGA (ALGER) » correspond à « Cheraga ».) */
export function sameBranch(invoiceBranch: string, chosen: string): boolean {
  const a = branchKey(invoiceBranch);
  const b = branchKey(chosen);
  return a !== "" && b !== "" && (a === b || a.startsWith(`${b} `));
}

/** Configuration d'un partenaire. */
export function partnerConfig(key: PartnerKey): PartnerConfig {
  return PARTNERS.find((partner) => partner.key === key) ?? PARTNERS[PARTNERS.length - 1]!;
}
