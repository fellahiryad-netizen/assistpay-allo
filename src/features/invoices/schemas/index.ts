import { z } from "zod";
import { ACTIVITIES } from "@/features/invoices/lib/activity";
import { telecomInputProblem } from "@/features/telecom/lib/telecom";
import { INVOICE_STATUS_KEYS, PAYMENT_MODE_KEYS, SENS_KEYS } from "@/features/invoices/types";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide (AAAA-MM-JJ).");
const optionalIsoDate = z
  .union([isoDate, z.literal("")])
  .nullish()
  .transform((value) => (value ? value : null));
const text = (max: number) => z.string().trim().max(max).default("");
const amount = z.coerce
  .number({ invalid_type_error: "Montant invalide." })
  .finite("Montant invalide.")
  .refine((value) => Math.abs(value) < 1e12, "Montant trop élevé.")
  .transform((value) => Math.round(value * 100) / 100);

/** Paramètres d'URL de la liste des factures. */
export const invoiceQuerySchema = z.object({
  sens: z.enum(SENS_KEYS).optional().catch(undefined),
  status: z.enum(INVOICE_STATUS_KEYS).optional().catch(undefined),
  annee: z.coerce.number().int().min(2000).max(2100).optional().catch(undefined),
  categorie: z.string().trim().max(120).optional().catch(undefined),
  q: z.string().trim().max(120).optional().catch(undefined),
  /** Recherche par montant (facture, débours ou frais). */
  m: z.string().trim().max(40).optional().catch(undefined),
  succursale: z.string().trim().max(120).optional().catch(undefined),
  /** Date de règlement exacte (AAAA-MM-JJ) : date de réception du virement ou du chèque. */
  d: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  /** Activité d'une facture fournisseur (assistance, bdg, autre). */
  activite: z.enum(ACTIVITIES).optional().catch(undefined),
  /** Classement simple : partenaire (crédit) ou fournisseur (débit). */
  p: z.string().trim().max(200).optional().catch(undefined),
  /** Classement simple : mois `AAAA-MM`, `sans-date` ou `tous`. */
  mois: z
    .string()
    .regex(/^(\d{4}-(0[1-9]|1[0-2])|tous|sans-date)$/)
    .optional()
    .catch(undefined),
  /** Famille de factures fournisseurs (onglets : assistance, bdg, remboursements, autres). */
  fam: z.enum(["assistance", "bdg", "remboursements", "autres"]).optional().catch(undefined),
  /** Nombre de lignes par page : 50, 100 (défaut), 200 ou « tout » (jusqu'à 1 000). */
  n: z.enum(["50", "100", "200", "tout"]).optional().catch(undefined),
  /** Ordre d'affichage : par date de création dans l'application (défaut : du plus récent) ou par date de facture. */
  tri: z.enum(["recent", "ancien", "creation", "creation-ancien"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});
export type InvoiceQuery = z.infer<typeof invoiceQuerySchema>;

/** Saisie ou modification d'une facture. */
export const invoiceInputSchema = z
  .object({
    sens: z.enum(SENS_KEYS, { errorMap: () => ({ message: "Choisissez Débit ou Crédit." }) }),
    status: z.enum(INVOICE_STATUS_KEYS).default("EN_ATTENTE"),
    categorie: text(120),
    tiers: z.string().trim().min(1, "Tiers requis.").max(200),
    numero: text(80),
    libelle: text(500),
    montant: amount.refine((value) => value > 0, "Le montant doit être positif."),
    dateFacture: optionalIsoDate,
    dateOperation: optionalIsoDate,
    mode: z
      .union([z.enum(PAYMENT_MODE_KEYS), z.literal("")])
      .nullish()
      .transform((value) => (value ? value : null)),
    cheque: text(80),
    banque: text(80),
    nature: text(120),
    succursale: text(120),
    periode: text(80),
    /** Activité d'une facture fournisseur : enregistrée dans `extra.activite` (sans objet pour une facture partenaire). */
    /** Facture BDG scindée : débours TTC et nombre de dossiers (frais = dossiers × 800 DA HT + TVA) ; le montant total en est déduit. */
    debours: z.coerce.number().finite().min(0).max(1e12).optional(),
    dossiers: z.coerce.number().int("Le nombre de dossiers doit être un nombre entier.").min(0).max(100000).optional(),
    /** Facture d'un opérateur télécom : premier et dernier mois payés (« AAAA-MM »), et type de ligne pour Algérie Télécom. */
    telecom: z.object({ periode: z.string().max(7).default(""), periodeFin: z.string().max(7).default(""), ligne: z.string().trim().max(120).default("") }).nullish(),
    activite: z.enum(ACTIVITIES, { errorMap: () => ({ message: "Choisissez l'activité : Assistance, BDG ou Autre." }) }).optional(),
  })
  .superRefine((value, ctx) => {
    const telecomProblem = value.sens === "DEBIT" ? telecomInputProblem(value.tiers, value.telecom, false) : null;
    if (telecomProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["telecom"], message: telecomProblem });
    if (value.sens === "DEBIT" && !value.activite) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["activite"], message: "Choisissez l'activité : Assistance, BDG ou Autre." });
    }
    if (value.status === "REGLE" && !value.dateOperation) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dateOperation"], message: "Date de règlement requise pour une facture réglée." });
    }
    /* Une facture TPA à un partenaire porte le nom de la compagnie qui paie (GAM ASSURANCE, TRUST ASSURANCE…), jamais Allo Assistance. */
    if (value.sens === "CREDIT" && /\btpa\b/i.test(value.categorie) && !/prestataire/i.test(value.categorie) && /^allo\s*assist/i.test(value.tiers.trim())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tiers"], message: "Pour une facture TPA, indiquez la compagnie qui paie (GAM ASSURANCE, TRUST ASSURANCE…) comme client, pas Allo Assistance." });
    }
    if (!value.dateFacture && !value.dateOperation) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dateFacture"], message: "Indiquez au moins la date de facture." });
    }
  });
export type InvoiceInput = z.infer<typeof invoiceInputSchema>;

/** Identifiant interne d'une facture. */
export const invoiceIdSchema = z.string().min(1).max(64);

/** Enregistrement d'un règlement. */
export const markPaidSchema = z.object({
  id: invoiceIdSchema,
  date: isoDate,
  mode: z.enum(PAYMENT_MODE_KEYS),
  reference: text(80),
  banque: text(80),
});
export type MarkPaidInput = z.infer<typeof markPaidSchema>;

/** Changement d'état simple (remise en attente, annulation). */
export const setStatusSchema = z.object({ id: invoiceIdSchema, status: z.enum(["EN_ATTENTE", "ANNULE"]) });
export type SetStatusInput = z.infer<typeof setStatusSchema>;

/** Geste commercial : la créance d'une facture partenaire est abandonnée, avec un motif. */
export const gestureSchema = z.object({ id: invoiceIdSchema, motif: z.string().trim().min(3, "Indiquez le motif du geste commercial (3 caractères au moins).").max(300) });
export type GestureInput = z.infer<typeof gestureSchema>;

/** Règlement groupé de plusieurs factures. */
export const bulkPaidSchema = z.object({
  ids: z.array(invoiceIdSchema).min(1, "Sélectionnez au moins une facture.").max(200, "200 factures au maximum à la fois."),
  date: isoDate,
  mode: z.enum(PAYMENT_MODE_KEYS),
  reference: text(80),
  banque: text(80),
});
export type BulkPaidInput = z.infer<typeof bulkPaidSchema>;

/** Suppression groupée de plusieurs factures. */
export const bulkDeleteSchema = z.object({
  ids: z.array(invoiceIdSchema).min(1, "Sélectionnez au moins une facture.").max(200, "200 factures au maximum à la fois."),
  motif: z.string().trim().max(300).default(""),
});
export type BulkDeleteInput = z.input<typeof bulkDeleteSchema>;

/** Changement d'activité de toutes les factures impayées d'un prestataire (de l'activité d'origine vers une autre). */
export const changeProviderActivitySchema = z
  .object({
    tiers: z.string().trim().min(1, "Prestataire requis.").max(200),
    from: z.enum(ACTIVITIES),
    to: z.enum(ACTIVITIES),
    /** Année du filtre affiché (même périmètre que le tableau) ; absent = toutes les années. */
    year: z.number().int().min(2000).max(2100).optional(),
    /** Nombre de factures annoncé dans la confirmation : l'opération est refusée si le nombre réel a changé. */
    expected: z.number().int().min(1).max(10_000),
  })
  .refine((value) => value.from !== value.to, { path: ["to"], message: "Choisissez une autre activité." });
export type ChangeProviderActivityInput = z.infer<typeof changeProviderActivitySchema>;
