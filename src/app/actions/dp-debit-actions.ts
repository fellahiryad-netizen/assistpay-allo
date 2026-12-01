"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { createMissingDebits } from "@/features/payment-requests/services/dp-debit-service";
import type { ActionResult } from "@/types";

/** Crée dans « Factures fournisseurs » le débit de chaque demande de paiement qui n'en a pas (administrateur). */
export async function createMissingDebitsAction(): Promise<ActionResult<{ created: number; linked: number; failed: number }>> {
  const result = await runAction(z.object({}), {}, (actor) => createMissingDebits(actor));
  if (result.success) {
    revalidatePath("/demandes", "layout");
    revalidatePath("/factures");
    revalidatePath("/tresorerie");
  }
  return result;
}
