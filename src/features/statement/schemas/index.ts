import { z } from "zod";
import { STATEMENT_STATUS_KEYS } from "@/features/statement/types";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Correspondance des colonnes choisie par l'utilisateur. */
export const columnMappingSchema = z.object({
  date: z.coerce.number().int().min(0, "Choisissez la colonne de date."),
  libelle: z.coerce.number().int().min(-1),
  ref: z.coerce.number().int().min(-1),
  credit: z.coerce.number().int().min(-1),
  debit: z.coerce.number().int().min(-1),
  montant: z.coerce.number().int().min(-1),
}).refine((value) => value.credit >= 0 || value.debit >= 0 || value.montant >= 0, {
  message: "Choisissez au moins une colonne de montant (crédit, débit ou montant).",
});

/** Ligne de relevé renvoyée par le navigateur pour validation. */
export const parsedLineSchema = z.object({
  key: z.string().min(5).max(80),
  date: isoDate,
  libelle: z.string().max(500),
  montant: z.number().positive().finite(),
  sens: z.enum(["CREDIT", "DEBIT"]),
  type: z.enum(["CHEQUE", "VIRMT", "VRSMT", ""]),
  numero: z.string().max(80),
});

const partSchema = z.enum(["tout", "debours", "frais"]);

/** Propositions de rapprochement cochées. */
export const applyProposalsSchema = z.object({
  proposals: z
    .array(
      z.object({
        line: parsedLineSchema,
        items: z.array(z.object({ invoiceId: z.string().min(1).max(64), part: partSchema, amount: z.number().positive() })).min(1).max(10),
      }),
    )
    .min(1, "Cochez au moins une proposition.")
    .max(500),
});
export type ApplyProposalsInput = z.infer<typeof applyProposalsSchema>;

/** Suggestions écartées : leurs lignes passent « à traiter » pour être corrigées à la main. */
export const rejectProposalsSchema = z.object({ lines: z.array(parsedLineSchema).min(1, "Aucune ligne à mettre de côté.").max(500) });
export type RejectProposalsInput = z.infer<typeof rejectProposalsSchema>;

/** Filtres de la liste des lignes du relevé. */
export const statementQuerySchema = z.object({
  status: z.enum(STATEMENT_STATUS_KEYS).optional().catch(undefined),
  sens: z.enum(["CREDIT", "DEBIT"]).optional().catch(undefined),
  month: z.string().regex(/^\d{4}-\d{2}$/).optional().catch(undefined),
  q: z.string().trim().max(120).optional().catch(undefined),
  /** « 1 » : seulement les virements cumulés (une ligne rapprochée à plusieurs factures). */
  cumul: z.enum(["1"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});
export type StatementQuery = z.infer<typeof statementQuerySchema>;

/** Identifiant d'une ligne du relevé. */
export const lineIdSchema = z.string().min(1).max(64);

/** Motifs d'une ligne ignorée (« hors suivi ») : toujours justifiés pour pouvoir être relus. */
export const IGNORE_MOTIFS = { frais_bancaires: "Frais bancaires", echange_interne: "Échange interne entre comptes", autre: "Autre (à préciser)" } as const;

/** Ignorer une ligne du relevé : motif obligatoire, précision obligatoire pour « autre ». */
export const ignoreLineSchema = z
  .object({ lineId: lineIdSchema, motif: z.enum(["frais_bancaires", "echange_interne", "autre"]), note: z.string().trim().max(200).default("") })
  .refine((value) => value.motif !== "autre" || value.note.length >= 3, { message: "Précisez le motif (3 caractères au moins).", path: ["note"] });
export type IgnoreLineInput = z.infer<typeof ignoreLineSchema>;

/** Recherche de factures pour une affectation manuelle (montant, succursale, nom ou n° de facture). */
export const assignSearchSchema = z.object({
  lineId: lineIdSchema,
  q: z.string().trim().max(120).default(""),
  /** Parcours guidé : partenaire, produit et succursale choisis. Quand ils sont donnés, la liste ne montre que ce choix. */
  partenaire: z.enum(["CAAT", "CAAR", "GAM", "TRUST", "MLA", "AUTRE"]).optional(),
  produit: z.enum(["Assistance", "BDG"]).optional(),
  succursale: z.string().trim().max(60).optional(),
});
export type AssignSearchInput = z.infer<typeof assignSearchSchema>;

/** Affectation manuelle d'une ligne à une ou plusieurs factures. */
export const assignLineSchema = z.object({
  lineId: lineIdSchema,
  items: z.array(z.object({ invoiceId: z.string().min(1).max(64), part: partSchema, paid: z.boolean().default(false) })).min(1, "Choisissez au moins une facture.").max(30),
});
export type AssignLineInput = z.infer<typeof assignLineSchema>;

/** Rapprochement de plusieurs virements reçus d'une même facture. */
export const assignLinesSchema = z.object({
  lineIds: z.array(lineIdSchema).min(1, "Choisissez au moins un virement.").max(30),
  invoiceId: z.string().min(1).max(64),
});
export type AssignLinesInput = z.infer<typeof assignLinesSchema>;

/** Recherche de factures pour le rapprochement de plusieurs virements. */
export const invoiceSearchSchema = z.object({
  q: z.string().trim().max(120).default(""),
  /** Partenaire (compagnie) choisi : seules ses factures sont proposées. */
  partenaire: z.enum(["CAAT", "CAAR", "GAM", "TRUST", "MLA", "AUTRE"]).optional(),
  /** Succursale choisie (CAAT, CAAR). */
  succursale: z.string().trim().max(60).optional(),
  /** Total des virements cochés : la facture au même reste à régler passe en premier. */
  total: z.number().nonnegative().optional(),
});
export type InvoiceSearchInput = z.infer<typeof invoiceSearchSchema>;

/** Création d'une facture à partir d'une ligne du relevé (paiement absent du suivi). */
export const createFromLineSchema = z.object({
  lineId: lineIdSchema,
  categorie: z.string().trim().min(1, "Catégorie requise.").max(120),
  tiers: z.string().trim().min(1, "Tiers requis.").max(200),
  numero: z.string().trim().max(80).default(""),
  libelle: z.string().trim().max(500).default(""),
  nature: z.string().trim().max(120).default(""),
});
export type CreateFromLineInput = z.infer<typeof createFromLineSchema>;

/** Rapprochement d'un débit global avec un envoi de virements. */
export const transferLinkSchema = z.object({ lineId: lineIdSchema, batchId: z.string().min(1).max(64) });
export type TransferLinkInput = z.infer<typeof transferLinkSchema>;

/** Rapprochement d'un débit avec une ligne déjà saisie au Débit. */
export const linkExistingSchema = z.object({ lineId: lineIdSchema, invoiceId: z.string().min(1).max(64) });
export type LinkExistingInput = z.infer<typeof linkExistingSchema>;

/** Validation d'un double emploi : lignes détaillées couvertes par un virement global. */
export const doubleEntrySchema = z.object({
  globalId: z.string().min(1).max(64),
  detailIds: z.array(z.string().min(1).max(64)).min(1, "Cochez au moins une ligne.").max(300),
});
export type DoubleEntryInput = z.infer<typeof doubleEntrySchema>;

/** « Ce n'est pas un doublon » pour une paire de virements globaux ou pour un global. */
export const notDoubleSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(2) });
export type NotDoubleInput = z.infer<typeof notDoubleSchema>;

/** Affectation d'un règlement CAAT à l'avance d'une succursale pour un mois donné. */
export const assignCaatSchema = z.object({
  lineId: lineIdSchema,
  succursale: z.string().min(1).max(40),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mois invalide."),
});
export type AssignCaatInput = z.infer<typeof assignCaatSchema>;

/** Affectation d'un virement global CAAT à plusieurs mois d'avance d'une même succursale (montant facultatif par mois). */
export const assignCaatMonthsSchema = z.object({
  lineId: lineIdSchema,
  succursale: z.string().min(1).max(40),
  months: z
    .array(z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mois invalide."), montant: z.number().min(0).max(1e12).optional() }))
    .min(1, "Cochez au moins un mois.")
    .max(12, "12 mois au maximum.")
    .refine((list) => new Set(list.map((item) => item.period)).size === list.length, "Un mois est coché deux fois."),
});
export type AssignCaatMonthsInput = z.infer<typeof assignCaatMonthsSchema>;
