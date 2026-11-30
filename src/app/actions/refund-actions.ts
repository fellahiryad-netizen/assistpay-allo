"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import type { RefundCompany } from "@/features/refunds/lib/refunds";
import { addRefundCompany } from "@/features/refunds/services/refund-service";
import type { ActionResult } from "@/types";

const companySchema = z.object({
  nom: z.string().trim().min(1, "Indiquez le nom de la compagnie.").max(60),
  succursales: z.array(z.string().trim().min(1).max(60)).max(60).default([]),
});

/** Ajoute une compagnie d'assurance à la liste des remboursements (administrateur). */
export async function addRefundCompanyAction(input: z.input<typeof companySchema>): Promise<ActionResult<RefundCompany[]>> {
  const result = await runAction(companySchema, input, addRefundCompany);
  if (result.success) {
    revalidatePath("/demandes", "layout");
  }
  return result;
}
