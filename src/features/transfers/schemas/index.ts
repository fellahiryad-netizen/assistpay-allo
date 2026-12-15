import { z } from "zod";

/** Produits des fichiers de virements : A = assistance routière, B = BDG. */
const productSchema = z.enum(["A", "B", "C"]);
/** Activités d'un compte RIB : A, B, ou C = autre fournisseur (hors fichiers de virements). */
const ribProductSchema = z.enum(["A", "B", "C"]);

/** Options du contrôle d'un fichier déposé. */
export const uploadCheckSchema = z.object({
  type: z.enum(["A", "B", "auto"]).default("auto"),
  mois: z.string().trim().min(3).max(20),
  annee: z.coerce.number().int().min(2020).max(2100),
});
export type UploadCheckOptions = z.infer<typeof uploadCheckSchema>;

/** Décision sur un envoi. */
export const decideBatchSchema = z.object({
  id: z.string().min(1).max(64),
  statut: z.enum(["valide", "rejete", "attente"]),
  comment: z.string().trim().max(500).default(""),
});
export type DecideBatchInput = z.infer<typeof decideBatchSchema>;

/** Correction du RIB d'une ligne d'un envoi : nouveau RIB (20 chiffres) et motif obligatoire. */
export const correctBatchLineSchema = z.object({
  id: z.string().min(1).max(64),
  row: z.number().int().min(0).max(100000),
  rib: z.string().trim().min(1, "Saisissez le nouveau RIB.").max(40),
  motif: z.string().trim().min(5, "Indiquez le motif de la correction (au moins quelques mots).").max(300),
});
export type CorrectBatchLineInput = z.infer<typeof correctBatchLineSchema>;

/** Rapprochement d'un envoi avec une ligne du relevé. */
export const matchingSchema = z.object({ batchId: z.string().min(1).max(64), lineId: z.string().min(1).max(64) });
export type MatchingInput = z.infer<typeof matchingSchema>;

const overrideSchema = z.object({
  rib: z.string().max(30).optional(),
  accountId: z.string().max(64).optional(),
  nom: z.string().trim().max(80).optional(),
  prenom: z.string().trim().max(80).optional(),
  adresse: z.string().trim().max(80).optional(),
});

/** Paramètres de l'état des virements. */
export const sheetSchema = z.object({
  product: productSchema,
  requestIds: z.array(z.string().min(1).max(64)).max(500),
  grouped: z.boolean().default(true),
  overrides: z.record(z.string().max(300), overrideSchema).default({}),
});
export type SheetInput = z.infer<typeof sheetSchema>;

/** Action sur un compte du référentiel RIB. */
export const ribActionSchema = z.object({
  id: z.string().min(1).max(64),
  action: z.enum(["valider", "refuser", "supprimer", "restaurer", "confirmer"]),
  replaceOld: z.boolean().default(false),
  /** Motif de la décision (refus d'un RIB proposé). */
  motif: z.string().trim().max(300).optional(),
});
export type RibActionInput = z.infer<typeof ribActionSchema>;

/** Ajout ou modification manuelle d'un compte. */
export const ribSaveSchema = z.object({
  id: z.string().max(64).optional(),
  rib: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .refine((value) => value.length === 20, "Le RIB doit compter 20 chiffres."),
  noms: z.array(z.string().trim().min(1).max(120)).min(1, "Indiquez au moins un nom.").max(10),
  types: z.array(ribProductSchema).min(1, "Choisissez au moins un produit."),
  wilaya: z.string().trim().max(60).default(""),
  code: z.string().trim().max(20).default(""),
  /** Motif de la correction : obligatoire pour un non-administrateur qui change un RIB existant. */
  motif: z.string().trim().max(300).optional(),
});
export type RibSaveInput = z.infer<typeof ribSaveSchema>;

/** Filtres du référentiel. */
export const ribQuerySchema = z.object({
  filtre: z.enum(["a_valider", "actifs", "supprimes", "tous"]).default("tous").catch("tous"),
  q: z.string().trim().max(120).optional().catch(undefined),
});
export type RibQuery = z.infer<typeof ribQuerySchema>;

/** Suppression d'envois rejetés. */
export const deleteBatchesSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(200) });
export type DeleteBatchesInput = z.infer<typeof deleteBatchesSchema>;

/** Demande d'ajout ou de retrait d'une ligne dans un envoi déjà établi (motif obligatoire). */
export const proposeLineChangeSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("ajouter"),
    id: z.string().min(1).max(64),
    ribId: z.string().min(1, "Choisissez le prestataire.").max(64),
    montant: z.coerce.number().positive("Saisissez le montant du virement.").max(1_000_000_000),
    motif: z.string().trim().min(5, "Indiquez le motif (au moins quelques mots).").max(300),
  }),
  z.object({
    op: z.literal("retirer"),
    id: z.string().min(1).max(64),
    row: z.number().int().min(0).max(100000),
    motif: z.string().trim().min(5, "Indiquez le motif (au moins quelques mots).").max(300),
  }),
]);
export type ProposeLineChangeInput = z.infer<typeof proposeLineChangeSchema>;

/** Décision d'un administrateur sur une demande de modification d'un envoi. */
export const decideLineChangeSchema = z.object({
  id: z.string().min(1).max(64),
  changeId: z.string().min(1).max(64),
  decision: z.enum(["valider", "refuser"]),
  motif: z.string().trim().max(300).optional(),
});
export type DecideLineChangeInput = z.infer<typeof decideLineChangeSchema>;
