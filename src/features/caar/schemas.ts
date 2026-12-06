import { z } from "zod";

/** Succursales CAAR suivies. */
export const CAAR_BRANCHES = ["Cheraga", "Bouzareah", "Oran", "Constantine", "Annaba"] as const;

/** Période et succursale d'un fichier de production. */
export const caarSaveSchema = z.object({
  annee: z.coerce.number().int().min(2020, "Année invalide.").max(2100, "Année invalide."),
  mois: z.coerce.number().int().min(1, "Mois invalide.").max(12, "Mois invalide."),
  succursale: z.enum(CAAR_BRANCHES, { errorMap: () => ({ message: "Choisissez la succursale." }) }),
});
/** Données validées de période / succursale. */
export type CaarSaveInput = z.infer<typeof caarSaveSchema>;

const pct = z.coerce.number().min(0, "Taux invalide.").max(100, "Taux invalide.");
/** Barème et taux saisis (taux et coefficients en pourcentage). */
export const caarBaremeSchema = z.object({
  prices: z.record(z.string(), z.coerce.number().min(0, "Tarif invalide.").max(1_000_000, "Tarif trop élevé.")),
  coefs: z.array(pct).length(4),
  avFee: z.coerce.number().min(0, "Frais invalides.").max(100_000, "Frais trop élevés."),
  options: z.object({ prorata: z.boolean(), avFull: z.boolean(), avAnyCoef: z.boolean(), palierAll: z.boolean(), feeAll: z.boolean() }),
  rates: z.object({ allo: pct, av: pct, tva: pct }),
  reset: z.boolean().optional(),
});
/** Barème saisi. */
export type CaarBaremeInput = z.infer<typeof caarBaremeSchema>;

/** Ajout d'une agence absente du réseau CAAR (ou modification : `ancienCode` désigne l'agence modifiée). */
export const caarAgenceSchema = z.object({
  ancienCode: z.string().trim().max(12).default(""),
  code: z.string().trim().min(1, "Code agence requis.").max(12, "Code agence trop long.").regex(/^[0-9A-Za-z-]+$/, "Code agence invalide."),
  succ: z.enum(["CHERAGA", "BOUZAREAH", "ANNABA", "CONSTANTINE", "ORAN"], { errorMap: () => ({ message: "Choisissez la succursale." }) }),
  type: z.enum(["AGD", "AGA"]),
  directeur: z.string().trim().max(120).default(""),
  adresse: z.string().trim().max(200).default(""),
  wilaya: z.string().trim().max(60).default(""),
  fichier: z.string().trim().max(200).default(""),
});
/** Agence à ajouter, validée. */
export type CaarAgenceInput = z.input<typeof caarAgenceSchema>;

/** Retrait ou réactivation d'une agence du réseau CAAR. */
export const caarArchiveSchema = z.object({ code: z.string().trim().min(1).max(12), archive: z.boolean() });
/** Saisie de retrait d'agence. */
export type CaarArchiveInput = z.input<typeof caarArchiveSchema>;
