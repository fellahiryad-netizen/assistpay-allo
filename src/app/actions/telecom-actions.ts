"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { OPERATORS } from "@/features/telecom/lib/telecom";
import { deleteTelecom, saveTelecom } from "@/features/telecom/services/telecom-service";
import type { ActionResult } from "@/types";

const date = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")]);
const entrySchema = z
  .object({
  id: z.string().trim().max(60).optional(),
  operateur: z.enum(OPERATORS, { message: "Choisissez l'opérateur." }),
  ligne: z.string().trim().max(120),
  periode: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choisissez le mois facturé."),
  periodeFin: z.union([z.literal(""), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Dernier mois invalide.")]),
  montant: z.number({ message: "Saisissez le montant." }).min(0, "Le montant ne peut pas être négatif.").max(1_000_000_000),
  echeance: date,
  recueLe: date,
  payeLe: date,
  commentaire: z.string().trim().max(300),
  })
  .refine((value) => !value.periodeFin || value.periodeFin > value.periode, { message: "Le dernier mois doit venir après le premier.", path: ["periodeFin"] });

/** Ajoute ou modifie une facture/un paiement télécom (Administrateur, Direction, Comptable). */
export async function saveTelecomAction(input: z.input<typeof entrySchema>): Promise<ActionResult<true>> {
  const result = await runAction(entrySchema, input, async (actor, { id, ...data }) => {
    const res = await saveTelecom(actor, data, id || undefined);
    return res.success ? { success: true as const, data: true as const } : res;
  });
  if (result.success) revalidatePath("/telecom");
  return result;
}

/** Supprime une ligne du suivi télécom (Administrateur et Direction). */
export async function deleteTelecomAction(input: { id: string }): Promise<ActionResult<true>> {
  const result = await runAction(z.object({ id: z.string().trim().min(1).max(60) }), input, async (actor, data) => {
    const res = await deleteTelecom(actor, data.id);
    return res.success ? { success: true as const, data: true as const } : res;
  });
  if (result.success) revalidatePath("/telecom");
  return result;
}
