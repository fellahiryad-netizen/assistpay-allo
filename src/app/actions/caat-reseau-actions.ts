"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/app/actions/action-helpers";
import { caatAgenceSchema, caatArchiveSchema, type CaatAgenceInput, type CaatArchiveInput } from "@/features/caat/schemas";
import { archiveAgenceCaat, saveAgenceCaat, type CaatAgenceRow } from "@/features/caat/services/caat-reseau";
import type { ActionResult } from "@/types";

/** Ajoute ou modifie une agence du réseau CAAT. */
export async function saveCaatAgenceAction(input: CaatAgenceInput): Promise<ActionResult<CaatAgenceRow>> {
  const result = await runAction(caatAgenceSchema, input, (actor, data) => saveAgenceCaat(actor, data));
  if (result.success) revalidatePath("/reseau-caat");
  return result;
}

/** Archive ou réactive une agence du réseau CAAT. */
export async function archiveCaatAgenceAction(input: CaatArchiveInput): Promise<ActionResult<CaatAgenceRow>> {
  const result = await runAction(caatArchiveSchema, input, (actor, data) => archiveAgenceCaat(actor, data));
  if (result.success) revalidatePath("/reseau-caat");
  return result;
}
