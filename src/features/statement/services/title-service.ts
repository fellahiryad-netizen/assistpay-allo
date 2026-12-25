import { db } from "@/lib/db";
import { jsonList } from "@/lib/json-list";
import type { Prisma } from "@/generated/prisma/client";
import { can } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import { titleTargets } from "@/features/transfers/lib/matching";

function obj(value: Prisma.JsonValue | null | undefined): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Prisma.JsonObject) : {};
}

/**
 * Remplace, dans le relevé (donc aussi dans la trésorerie et le suivi), le libellé de la banque (« VIRT DE SALAIRES… »)
 * par le titre de l'envoi de virements de même montant (« VRMNT_BDG_12 »). Le libellé d'origine reste dans la ligne.
 * Ne touche que les cas sans ambiguïté ; sans effet si rien ne correspond. Renvoie le nombre de lignes corrigées.
 */
export async function alignStatementTitles(actor: AuthUser): Promise<number> {
  // Modifie des lignes du relevé : sans le droit de modification du relevé, rien n'est touché.
  if (!can(actor, "RELEVE", "EDIT")) return 0;
  try {
    const batches = await db.transferBatch.findMany({ where: { status: { not: "rejete" } }, select: { id: true, ref: true, debit: true } });
    const usable = batches.map((batch) => ({ id: batch.id, ref: batch.ref, debit: decimalToNumber(batch.debit) })).filter((batch) => batch.debit > 0 && batch.ref);
    if (usable.length === 0) return 0;
    const rows = await db.bankStatementLine.findMany({ where: { sens: "DEBIT", montant: { in: batches.map((batch) => batch.debit).filter((debit) => decimalToNumber(debit) > 0) } } });
    const eligible = rows.filter((row) => !jsonList(row.invoiceRefs).some((ref) => ref.startsWith("rh:")));
    const targets = titleTargets(
      usable,
      eligible.map((row) => {
        const claimed = obj(row.extra).rapprocheEnvoi;
        const refused = obj(row.extra).envoiNon;
        return { id: row.id, libelle: row.libelle, montant: decimalToNumber(row.montant), refused: Array.isArray(refused) ? refused.map(String) : [], claimedBy: typeof claimed === "string" ? claimed : null };
      }),
    );
    for (const target of targets) {
      const row = eligible.find((entry) => entry.id === target.lineId);
      if (!row) continue;
      const base = obj(row.extra);
      const original = typeof base.libelleBanque === "string" && base.libelleBanque ? base.libelleBanque : row.libelle;
      await db.bankStatementLine.update({
        where: { id: row.id },
        data: { libelle: target.title, extra: { ...base, libelleBanque: original, rapprocheEnvoi: target.batchId } as Prisma.InputJsonObject },
      });
    }
    if (targets.length > 0) await logAction(actor, "Relevé : titres corrigés automatiquement", `${targets.length} ligne(s) renommée(s) d'après le titre de l'envoi de virements`);
    return targets.length;
  } catch (error) {
    console.error("[releve] titres des virements :", error);
    return 0;
  }
}
