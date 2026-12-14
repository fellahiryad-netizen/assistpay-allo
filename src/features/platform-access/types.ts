/** Plateformes dont on garde les accès. */
export const PLATEFORMES = ["CAAR", "CAAT"] as const;
/** Plateforme (compagnie). */
export type Plateforme = (typeof PLATEFORMES)[number];

/** Catégories de compte. */
export const CATEGORIES = ["AGENCE", "AGA", "SUCCURSALE", "DIRECTION", "AUTRE"] as const;
/** Catégorie de compte. */
export type Categorie = (typeof CATEGORIES)[number];

/** Libellés français des catégories. */
export const CATEGORIE_LABELS: Readonly<Record<Categorie, string>> = {
  AGENCE: "Agence",
  AGA: "Agent général (AGA)",
  SUCCURSALE: "Compte de la succursale",
  DIRECTION: "Direction",
  AUTRE: "Autre",
};

/** Compte d'accès à la plateforme CALL360. */
export interface PlatformAccountItem {
  id: string;
  plateforme: Plateforme;
  succursale: string;
  categorie: Categorie;
  code: string;
  nom: string;
  identifiant: string;
  motDePasse: string;
  note: string;
  archive: boolean;
  updatedAt: string;
}
