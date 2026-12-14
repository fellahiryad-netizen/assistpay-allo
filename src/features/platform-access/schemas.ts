import { z } from "zod";
import { CATEGORIES, PLATEFORMES } from "@/features/platform-access/types";

const text = (max: number) => z.string({ invalid_type_error: "Texte attendu." }).trim().max(max, `Texte trop long (${max} caractères au plus).`);

/** Ajout (sans `id`) ou modification d'un compte d'accès. */
export const platformAccountSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  plateforme: z.enum(PLATEFORMES, { errorMap: () => ({ message: "Choisissez CAAR ou CAAT." }) }),
  succursale: text(60).refine((value) => value.length > 0, "La succursale est obligatoire."),
  categorie: z.enum(CATEGORIES, { errorMap: () => ({ message: "Catégorie non reconnue." }) }),
  code: text(30),
  nom: text(120).refine((value) => value.length > 0, "Le nom de l'agence est obligatoire."),
  identifiant: text(120),
  motDePasse: text(120),
  note: text(240),
});
/** Valeurs du formulaire d'un compte. */
export type PlatformAccountInput = z.infer<typeof platformAccountSchema>;

/** Archivage ou remise en service d'un compte. */
export const archiveAccountSchema = z.object({ id: z.string().min(1).max(64), archive: z.boolean() });
/** Données d'archivage. */
export type ArchiveAccountInput = z.infer<typeof archiveAccountSchema>;
