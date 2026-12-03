import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { findDuplicates, type DuplicateCandidate, type DuplicateGroup } from "@/features/invoices/lib/duplicates";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

const day = (d: Date | null): string => (d ? d.toISOString().slice(0, 10) : "");

/** Doublons possibles parmi les factures fournisseurs, avec le droit de suppression de la personne connectée. */
export interface DuplicatesView {
  groups: DuplicateGroup[];
  canDelete: boolean;
  canEdit: boolean;
  isAdmin: boolean;
}

/** Liste les doublons possibles des factures fournisseurs (lecture seule). */
export async function listDuplicates(actor: AuthUser): Promise<ActionResult<DuplicatesView>> {
  const guard = requireAccess(actor, "FFOUR");
  if (!guard.success) return guard;
  try {
    const rows = await db.invoice.findMany({
      where: { sens: "DEBIT", status: { not: "ANNULE" }, archived: false, ...(can(actor, "RH") ? {} : { payroll: false }) },
      select: { id: true, numero: true, tiers: true, libelle: true, montant: true, status: true, dateFacture: true, dateOperation: true, origine: true, createdAt: true },
    });
    const candidates: DuplicateCandidate[] = rows.map((r) => ({
      id: r.id,
      numero: r.numero,
      tiers: r.tiers.trim(),
      libelle: r.libelle.slice(0, 120),
      montant: Number(r.montant),
      status: r.status as DuplicateCandidate["status"],
      dateFacture: day(r.dateFacture),
      dateOperation: day(r.dateOperation),
      origine: r.origine,
      creeLe: day(r.createdAt),
    }));
    return ok({ groups: findDuplicates(candidates), canDelete: can(actor, "A_SUPPR", "EDIT"), canEdit: can(actor, "FFOUR", "EDIT"), isAdmin: actor.isAdmin });
  } catch (error) {
    console.error("[factures] recherche des doublons :", error);
    return fail("Les doublons n'ont pas pu être recherchés.", "DATABASE");
  }
}
