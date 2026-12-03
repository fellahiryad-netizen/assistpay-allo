"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import { ignoreDuplicateGroup, restoreDuplicates } from "@/features/invoices/services/duplicate-service";
import type { ActionResult } from "@/types";

const ignoreSchema = z.object({ key: z.string().min(3).max(300), label: z.string().trim().min(1).max(300) });
const restoreSchema = z.object({});

/** « Ce n'est pas un doublon » : écarte un groupe de la liste et de l'alerte. */
export async function ignoreDuplicateAction(input: z.input<typeof ignoreSchema>): Promise<ActionResult<true>> {
  const result = await runAction(ignoreSchema, input, ignoreDuplicateGroup);
  if (result.success) revalidatePath("/", "layout");
  return result;
}

/** Remet dans la liste les groupes précédemment écartés. */
export async function restoreDuplicatesAction(): Promise<ActionResult<true>> {
  const result = await runAction(restoreSchema, {}, (actor) => restoreDuplicates(actor));
  if (result.success) revalidatePath("/", "layout");
  return result;
}
