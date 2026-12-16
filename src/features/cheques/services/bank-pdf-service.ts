import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { parseBankTransferList, type BankTransferList } from "@/features/cheques/lib/bank-transfer-list";
import { fail, ok, type ActionResult } from "@/types";

/**
 * Lit le PDF « Liste des transactions » d'un virement groupé envoyé par la banque du payeur (GAM, par exemple) : payeur, date,
 * référence, total et montant de chaque virement. Le rapprochement avec les factures se fait ensuite à l'écran.
 */
export async function readBankTransferPdf(actor: AuthUser, bytes: Uint8Array): Promise<ActionResult<BankTransferList>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  try {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    const list = parseBankTransferList(text);
    if (!list) return fail("Ce PDF ne ressemble pas à une liste de virements de la banque (« Liste des transactions »). Collez les montants à la main dans « Détail du payeur ».", "VALIDATION");
    return ok(list);
  } catch (error) {
    console.error("[virement] lecture du PDF :", error);
    return fail("Le PDF n'a pas pu être lu. Collez les montants à la main dans « Détail du payeur ».", "VALIDATION");
  }
}
