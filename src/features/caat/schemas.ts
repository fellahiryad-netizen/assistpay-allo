import { z } from "zod";
import { CAAT_SUCCS } from "@/features/caat/data/reseau";

/** Ajout ou modification d'une agence du réseau CAAT. `ancienCode` / `ancienneSucc` désignent l'agence modifiée (vides pour un ajout). */
export const caatAgenceSchema = z.object({
  code: z.string().trim().min(1, "Code agence requis.").max(14, "Code agence trop long.").regex(/^[0-9A-Za-z/-]+$/, "Code agence invalide."),
  succ: z.enum(CAAT_SUCCS, { errorMap: () => ({ message: "Choisissez la succursale." }) }),
  type: z.enum(["AG", "AGA"]),
  nom: z.string().trim().min(1, "Nom de l'agence requis.").max(120),
  email: z.string().trim().max(120).default(""),
  ancienCode: z.string().trim().max(14).default(""),
  ancienneSucc: z.string().trim().max(40).default(""),
});
/** Saisie d'une agence CAAT. */
export type CaatAgenceInput = z.input<typeof caatAgenceSchema>;

/** Archivage ou réactivation d'une agence. */
export const caatArchiveSchema = z.object({ code: z.string().trim().min(1).max(14), succ: z.enum(CAAT_SUCCS), archive: z.boolean() });
/** Saisie d'archivage. */
export type CaatArchiveInput = z.input<typeof caatArchiveSchema>;
