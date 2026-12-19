"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { reactivatePartner, stopPartner } from "@/features/partners/services/partner-status-service";
import type { ActionResult } from "@/types";

const keySchema = z.string().trim().min(1).max(60);

/** Marque un partenaire comme arrêté (administrateur) : ses factures et son historique restent. */
export async function stopPartnerAction(input: { key: string; date: string; motif: string }): Promise<ActionResult<true>> {
  const schema = z.object({ key: keySchema, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date d'arrêt invalide."), motif: z.string().trim().max(200) });
  const result = await runAction(schema, input, async (actor, data) => {
    const res = await stopPartner(actor, data);
    return res.success ? { success: true as const, data: true as const } : res;
  });
  if (result.success) {
    revalidatePath("/partenaires");
    revalidatePath("/facturation");
  }
  return result;
}

/** Réactive un partenaire arrêté (administrateur). */
export async function reactivatePartnerAction(input: { key: string }): Promise<ActionResult<true>> {
  const result = await runAction(z.object({ key: keySchema }), input, async (actor, data) => {
    const res = await reactivatePartner(actor, data.key);
    return res.success ? { success: true as const, data: true as const } : res;
  });
  if (result.success) {
    revalidatePath("/partenaires");
    revalidatePath("/facturation");
  }
  return result;
}
