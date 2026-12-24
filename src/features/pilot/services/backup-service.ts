import { db } from "@/lib/db";
import { writeWorkbook } from "@/lib/spreadsheet";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { canAccessTreasury } from "@/features/treasury/services/treasury-access";
import { ok, type ActionResult } from "@/types";
import { todayIso } from "@/utils/dates";

type Flat = Record<string, string | number | null>;

function flatten(row: Record<string, unknown>): Flat {
  const out: Flat = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) out[key] = "";
    else if (value instanceof Date) out[key] = value.toISOString().slice(0, value.getUTCHours() || value.getUTCMinutes() ? 19 : 10);
    else if (typeof value === "object" && "toNumber" in (value as object)) out[key] = Number(String(value));
    else if (typeof value === "object") out[key] = JSON.stringify(value).slice(0, 32_000);
    else if (typeof value === "string" || typeof value === "number") out[key] = value;
    else if (typeof value === "boolean") out[key] = value ? "oui" : "non";
    else out[key] = String(value);
  }
  return out;
}

/** Préfixes de réglages exclus de la sauvegarde : compteurs de connexion toujours ; trésorerie sans accès à l'onglet. */
export function excludedSettingPrefixes(withTreasury: boolean): string[] {
  return withTreasury ? ["login:"] : ["login:", "tresorerie:"];
}

/**
 * Sauvegarde complète (fin de mois) : factures, relevé, demandes de paiement, factures établies, productions CAAR,
 * envois de virements, RIB, journal — et RH si l'utilisateur y a accès. Format Excel lisible ou JSON complet.
 */
export async function buildBackup(actor: AuthUser, format: "xlsx" | "json"): Promise<ActionResult<{ name: string; bytes: Uint8Array; type: string }>> {
  const guard = requireAccess(actor, "PILOT");
  if (!guard.success) return guard;
  const withPayroll = can(actor, "RH");
  const [factures, releve, demandesPaiement, facturesEtablies, caarProduction, virements, rib, rh, reglages, affectations, rappels, caarDetail, fichiersMla, fichiersRegul, fichiersPartenaires] = await Promise.all([
    db.invoice.findMany({ where: withPayroll ? {} : { payroll: false }, orderBy: { createdAt: "asc" } }),
    db.bankStatementLine.findMany({ orderBy: { date: "asc" } }),
    db.paymentRequest.findMany({ orderBy: { createdAt: "asc" } }),
    db.issuedInvoice.findMany({ orderBy: { createdAt: "asc" } }),
    db.caarProduction.findMany({ orderBy: [{ annee: "asc" }, { mois: "asc" }] }),
    db.transferBatch.findMany({ orderBy: { updatedAt: "asc" } }),
    db.providerRib.findMany(),
    withPayroll ? db.hrEntry.findMany({ orderBy: { date: "asc" } }) : Promise.resolve([]),
    // Réglages (primes MLA par année, brouillons, alertes) ; les compteurs de connexion n'en font pas partie.
    // Les clés « tresorerie: » (solde, scénarios) ne sont sauvegardées que pour les profils qui ont accès à la trésorerie.
    db.setting.findMany({ where: { AND: excludedSettingPrefixes(canAccessTreasury(actor)).map((prefix) => ({ NOT: { key: { startsWith: prefix } } })) }, orderBy: { key: "asc" } }),
    // Rattachements virement / facture, rappels envoyés, détail des productions CAAR et liste des fichiers déposés (sans leur contenu binaire).
    db.allocation.findMany({ orderBy: { createdAt: "asc" } }),
    db.reminder.findMany({ orderBy: { sentAt: "asc" } }),
    db.caarProductionChunk.findMany({ orderBy: [{ productionId: "asc" }, { k: "asc" }] }),
    db.mlaFile.findMany({ select: { id: true, kind: true, month: true, name: true, size: true, uploadedBy: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.regulFile.findMany({ select: { id: true, produit: true, succursale: true, periode: true, name: true, size: true, uploadedBy: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.partnerFile.findMany({ select: { id: true, partenaire: true, libelle: true, mois: true, name: true, size: true, uploadedBy: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const data: Record<string, unknown[]> = { factures, releve, affectations, demandesPaiement, facturesEtablies, caarProduction, virements, rib, rappels, reglages, fichiersMla, fichiersRegul, fichiersPartenaires, ...(withPayroll ? { rh } : {}) };
  const stamp = todayIso();
  await logAction(actor, "Sauvegarde complète téléchargée", `${stamp} (${format.toUpperCase()})`);
  if (format === "json") {
    const json = JSON.stringify({ exporte: new Date().toISOString(), par: actor.name, ...data, caarDetail });
    return ok({ name: `Sauvegarde_AssistPay_${stamp}.json`, bytes: new TextEncoder().encode(json), type: "application/json" });
  }
  const sheets = Object.entries(data)
    .filter(([, rows]) => rows.length)
    .map(([name, rows]) => {
      const flat = rows.map((row) => flatten(row as Record<string, unknown>));
      const headers = Object.keys(flat[0] ?? {});
      return { name: name.slice(0, 31), rows: [headers, ...flat.map((row) => headers.map((header) => row[header] ?? ""))] };
    });
  return ok({ name: `Sauvegarde_AssistPay_${stamp}.xlsx`, bytes: writeWorkbook(sheets), type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
