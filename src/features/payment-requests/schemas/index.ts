import { z } from "zod";
import { DP_MODES, DP_PRODUCTS } from "@/features/payment-requests/types";

/** Filtres de la liste. */
export const dpQuerySchema = z.object({
  filtre: z.enum(["a_valider", "non_payee", "incomplete", "toutes"]).default("toutes").catch("toutes"),
  q: z.string().trim().max(120).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});
export type DpQuery = z.infer<typeof dpQuerySchema>;

/** Modification d'une demande. */
export const dpUpdateSchema = z.object({
  id: z.string().min(1).max(64),
  date: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")])
    .transform((value) => (value ? value : null)),
  beneficiaire: z.string().trim().min(1, "Bénéficiaire requis.").max(200).transform((value) => value.toUpperCase()),
  adresse: z.string().trim().max(200).default(""),
  montant: z.coerce.number().positive("Montant invalide.").max(1e12),
  nature: z.string().trim().max(300).default(""),
  mode: z.enum(DP_MODES),
  produit: z.enum(DP_PRODUCTS),
  pieces: z.array(z.string().trim().max(200)).max(30),
  validate: z.boolean().default(false),
  /** Opérateur télécom (Algérie Télécom, Ooredoo, Mobilis) : mois payés, obligatoires. Absent pour un autre bénéficiaire. */
  telecom: z
    .object({
      periode: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Indiquez le premier mois payé."),
      periodeFin: z.union([z.literal(""), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Dernier mois payé invalide.")]).default(""),
      ligne: z.string().trim().max(120).default(""),
    })
    .nullable()
    .default(null),
  /** Remboursement client : compagnie d'assurance et, pour CAAT/CAAR, succursale. Absent pour une autre nature de dépense. */
  remboursement: z
    .object({ compagnie: z.string().trim().min(1, "Choisissez la compagnie d'assurance.").max(60), succursale: z.string().trim().max(60).default(""), agence: z.string().trim().max(80).default("") })
    .nullable()
    .default(null),
  /** Trop-versé à déduire : dossiers à tort et motif. `montant` ci-dessus est alors le net à payer. Absent : aucune retenue. */
  retenue: z
    .object({
      lignes: z
        .array(
          z.object({
            dossier: z.string().trim().min(1, "Indiquez le numéro du dossier à tort.").max(60),
            facture: z.string().trim().max(60).default(""),
            date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]).default(""),
            montant: z.coerce.number().positive("Montant de dossier invalide.").max(1e12),
          }),
        )
        .min(1)
        .max(60),
      motif: z.string().trim().max(300).default(""),
    })
    .nullable()
    .default(null),
});
export type DpUpdateInput = z.infer<typeof dpUpdateSchema>;

/** Création d'une demande à partir de factures fournisseurs. */
export const dpCreateSchema = z.object({ invoiceIds: z.array(z.string().min(1).max(64)).min(1, "Choisissez au moins une facture.").max(50) });
export type DpCreateInput = z.infer<typeof dpCreateSchema>;

/** Liaison d'une demande à des factures. */
export const dpLinkSchema = z.object({ id: z.string().min(1).max(64), invoiceIds: z.array(z.string().min(1).max(64)).max(50) });
export type DpLinkInput = z.infer<typeof dpLinkSchema>;

/** Identifiant d'une demande. */
export const dpIdSchema = z.string().min(1).max(64);

/** Demandes proposées à l'impression multiple : « non_payee » (défaut), « a_valider » ou « toutes ». */
export const dpPrintListSchema = z.object({ filtre: z.enum(["a_valider", "non_payee", "toutes"]).default("non_payee") });
/** Filtre validé de l'impression multiple. */
export type DpPrintListInput = z.infer<typeof dpPrintListSchema>;

/** Modification de l'avoir d'une demande avec retenue : numéro, date, prestataire, coordonnées fiscales et dossiers. */
export const avoirContenuSchema = z.object({
  id: z.string().min(1).max(64),
  num: z.string().trim().min(1, "Le numéro de l'avoir est obligatoire.").max(60),
  date: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Date de l'avoir invalide.").default(""),
  lieu: z.string().trim().max(80).default(""),
  prestataire: z.string().trim().min(1, "Le nom du prestataire est obligatoire.").max(160),
  adresse: z.string().trim().max(240).default(""),
  tel: z.string().trim().max(60).default(""),
  rc: z.string().trim().max(60).default(""),
  nif: z.string().trim().max(60).default(""),
  ai: z.string().trim().max(60).default(""),
  lignes: z
    .array(z.object({ dossier: z.string().trim().max(60), facture: z.string().trim().max(60), date: z.string().trim().max(10), montant: z.number().positive("Chaque montant doit être supérieur à zéro.").max(1_000_000_000) }))
    .min(1, "L'avoir doit avoir au moins une ligne.")
    .max(200),
});
export type AvoirContenuInput = z.infer<typeof avoirContenuSchema>;

/** Changement du suivi d'un avoir sur retenue. */
export const avoirRetenueStatusSchema = z.object({ id: z.string().min(1).max(64), statut: z.enum(["a_envoyer", "envoye", "signe"]) });
export type AvoirRetenueStatusInput = z.infer<typeof avoirRetenueStatusSchema>;
