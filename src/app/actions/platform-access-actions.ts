"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/app/actions/action-helpers";
import { archiveAccountSchema, platformAccountSchema, type ArchiveAccountInput, type PlatformAccountInput } from "@/features/platform-access/schemas";
import { archivePlatformAccount, savePlatformAccount } from "@/features/platform-access/services/platform-access-service";
import type { ActionResult } from "@/types";

/** Ajout ou modification d'un compte d'accès à la plateforme. */
export async function savePlatformAccountAction(input: PlatformAccountInput): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(platformAccountSchema, input, savePlatformAccount);
  if (result.success) revalidatePath("/acces-plateforme");
  return result;
}

/** Archivage ou remise en service d'un compte d'accès. */
export async function archivePlatformAccountAction(input: ArchiveAccountInput): Promise<ActionResult<{ id: string }>> {
  const result = await runAction(archiveAccountSchema, input, archivePlatformAccount);
  if (result.success) revalidatePath("/acces-plateforme");
  return result;
}
