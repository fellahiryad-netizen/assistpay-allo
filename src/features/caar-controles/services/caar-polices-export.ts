import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import type { CaarPolicesQuery } from "@/features/caar-controles/services/caar-polices";
import { buildCaarPolicesSheets } from "@/features/caar-controles/services/caar-polices-sheets";
import { caarPolices } from "@/features/caar-controles/services/caar-polices-store";
import { writeTableWorkbook } from "@/lib/spreadsheet";
import { fail, ok, type ActionResult } from "@/types";
import { todayIso } from "@/utils/dates";

/** Classeur Excel des polices non retrouvées, annulées et avec sinistre de CAAR Régul 10 %. */
export async function exportCaarPolices(actor: AuthUser, query: CaarPolicesQuery): Promise<ActionResult<{ bytes: Uint8Array; name: string }>> {
  const guard = requireAccess(actor, "A_EXPORT", "EDIT");
  if (!guard.success) return guard;
  const view = await caarPolices(actor, query);
  if (!view.success) return view;
  if (!view.data.blocks.length) return fail("Aucune régularisation conservée pour cette sélection : rechargez les fichiers de régularisation.", "NOT_FOUND");
  try {
    const bytes = await writeTableWorkbook(buildCaarPolicesSheets(view.data));
    return ok({ bytes, name: `Polices_regul_CAAR_${query.succ || "TOUTES"}_${todayIso()}.xlsx` });
  } catch (error) {
    console.error("[caar-regul] export polices :", error);
    return fail("Le classeur n'a pas pu être créé.");
  }
}
