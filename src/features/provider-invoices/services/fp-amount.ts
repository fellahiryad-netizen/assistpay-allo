import { z } from "zod";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { toInvoiceDTO } from "@/features/invoices/services/invoice-mapper";
import { updateInvoice } from "@/features/invoices/services/invoice-service";
import type { InvoiceInput } from "@/features/invoices/schemas";
import { fpRead, fpWrite } from "@/features/provider-invoices/services/fp-store";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

/** Correction du montant d'une facture prestataire déjà établie. */
export const fpAmountSchema = z.object({ id: z.string().min(1).max(64), mt: z.number().positive("Le montant doit être positif.").max(1_000_000_000) });
export type FpAmountInput = z.infer<typeof fpAmountSchema>;

/**
 * Corrige le montant d'une facture du suivi sans la supprimer ni la refaire.
 * Si la facture fournisseur existe déjà, la correction passe par elle (demande de paiement et état de virements suivent, journal complet) ;
 * refusée une fois la facture réglée.
 */
export async function fpSetAmount(actor: AuthUser, input: FpAmountInput): Promise<ActionResult<{ mt: number }>> {
  const guard = requireAccess(actor, "FFOUR", "EDIT");
  if (!guard.success) return guard;
  const parsed = fpAmountSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Montant invalide.", "VALIDATION");
  input = parsed.data;
  try {
    const req = await fpRead(input.id);
    if (!req) return fail("Facture introuvable.", "NOT_FOUND");
    if (req.st === "ANNULEE") return fail("Cette facture est annulée.", "CONFLICT");
    if (req.mt === input.mt) return ok({ mt: input.mt });
    if (!req.invoiceLegacyId) {
      await fpWrite({ ...req, mt: input.mt, hist: [...req.hist, { st: "MODIF", le: new Date().toISOString(), par: actor.name, note: `montant ${req.mt ?? "—"} → ${input.mt}` }] });
      await logAction(actor, "Facture prestataire", `${req.num} : montant corrigé ${req.mt ?? "—"} → ${input.mt}`);
      return ok({ mt: input.mt });
    }
    const row = await db.invoice.findUnique({ where: { legacyId: req.invoiceLegacyId } });
    if (!row) return fail("La facture fournisseur liée est introuvable.", "NOT_FOUND");
    if (row.status === "REGLE" || req.st === "PAYEE") return fail("Cette facture est déjà réglée : le montant ne peut plus être changé ici. Remettez d'abord le règlement en attente.", "CONFLICT");
    const dto = toInvoiceDTO(row);
    if (dto.partiel) return fail("Des acomptes sont déjà enregistrés sur cette facture : corrigez-la depuis Factures fournisseurs.", "CONFLICT");
    if (!dto.activite) return fail("La facture fournisseur n'a pas d'activité : corrigez-la depuis Factures fournisseurs.", "VALIDATION");
    const patch: InvoiceInput = {
      sens: dto.sens,
      status: dto.status === "ANNULE" ? "EN_ATTENTE" : (dto.status as InvoiceInput["status"]),
      categorie: dto.categorie,
      tiers: dto.tiers,
      numero: dto.numero,
      libelle: dto.libelle,
      montant: input.mt,
      dateFacture: dto.dateFacture ?? "",
      dateOperation: dto.dateOperation ?? "",
      mode: dto.mode,
      cheque: dto.cheque,
      banque: dto.banque,
      nature: dto.nature,
      succursale: dto.succursale,
      periode: dto.periode,
      activite: dto.activite,
    };
    const result = await updateInvoice(actor, row.id, patch);
    if (!result.success) return result;
    return ok({ mt: input.mt });
  } catch (error) {
    console.error("[factures-prestataires] correction du montant :", error);
    return fail("Le montant n'a pas pu être corrigé.", "DATABASE");
  }
}
