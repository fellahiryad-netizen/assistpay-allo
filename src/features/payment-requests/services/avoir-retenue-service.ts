import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import {
  buildAvoirRetenue,
  missingFiscal,
  providerFiscalKey,
  readAvoirRetenue,
  readProviderFiscal,
  type AvoirRetenueData,
  type AvoirRetenueInfo,
  type AvoirRetenueRecord,
  type ProviderFiscal,
} from "@/features/payment-requests/lib/avoir-retenue";
import { readRetenue } from "@/features/payment-requests/lib/retenue";
import type { AvoirRetenueStatusInput, ProviderFiscalInput } from "@/features/payment-requests/schemas";
import { fail, ok, type ActionResult } from "@/types";
import { toIsoDate } from "@/utils/dates";

/** Clé du registre des coordonnées fiscales des prestataires (réutilisées d'un avoir à l'autre). */
const REGISTRY_KEY = "prestataires-fiscal";

const EMPTY_FISCAL: ProviderFiscal = { adresse: "", tel: "", rc: "", nif: "", ai: "" };

async function readRegistry(): Promise<unknown> {
  const row = await db.setting.findUnique({ where: { key: REGISTRY_KEY } });
  return row?.value ?? {};
}

/** Avoir sur retenue d'une demande (null s'il n'y a pas de retenue) avec les coordonnées déjà connues du prestataire. */
export async function getAvoirRetenueInfo(actor: AuthUser, id: string): Promise<ActionResult<AvoirRetenueInfo | null>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const avoir = readAvoirRetenue(request.extra);
    if (!avoir || avoir.annule) return ok(null);
    const known = readProviderFiscal(await readRegistry(), request.beneficiaire) ?? EMPTY_FISCAL;
    const fiscal = { ...known, adresse: known.adresse || request.adresse };
    return ok({ avoir, fiscal, manquant: missingFiscal(fiscal) });
  } catch (error) {
    console.error("[avoir-retenue] lecture :", error);
    return fail("L'avoir de cette demande n'a pas pu être chargé.", "DATABASE");
  }
}

/** Enregistre les coordonnées fiscales du prestataire de la demande ; elles resservent pour ses prochains avoirs. */
export async function saveProviderFiscal(actor: AuthUser, input: ProviderFiscalInput): Promise<ActionResult<AvoirRetenueInfo | null>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id: input.id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const registry = { ...((await readRegistry()) as Record<string, unknown>) };
    const fiscal: ProviderFiscal = { adresse: input.adresse.trim(), tel: input.tel.trim(), rc: input.rc.trim(), nif: input.nif.trim(), ai: input.ai.trim() };
    registry[providerFiscalKey(request.beneficiaire)] = fiscal;
    await db.setting.upsert({ where: { key: REGISTRY_KEY }, create: { key: REGISTRY_KEY, value: registry as Prisma.InputJsonObject }, update: { value: registry as Prisma.InputJsonObject } });
    await logAction(actor, "Coordonnées fiscales d'un prestataire", `${request.beneficiaire} (demande ${request.ref}) : adresse, RC ${fiscal.rc || "—"}, NIF ${fiscal.nif || "—"}`);
    return getAvoirRetenueInfo(actor, input.id);
  } catch (error) {
    console.error("[avoir-retenue] coordonnées :", error);
    return fail("Les coordonnées n'ont pas pu être enregistrées.", "DATABASE");
  }
}

/** Change le suivi de l'avoir : à envoyer, envoyé au prestataire, ou exemplaire signé reçu. */
export async function setAvoirRetenueStatus(actor: AuthUser, input: AvoirRetenueStatusInput): Promise<ActionResult<true>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id: input.id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const avoir = readAvoirRetenue(request.extra);
    if (!avoir) return fail("Cette demande n'a pas d'avoir.", "VALIDATION");
    const extra = { ...(request.extra as Record<string, unknown>), avoirRetenue: { ...avoir, statut: input.statut } };
    await db.paymentRequest.update({ where: { id: request.id }, data: { extra: extra as Prisma.InputJsonObject } });
    await logAction(actor, "Suivi d'un avoir sur retenue", `${avoir.num} – ${request.beneficiaire} : ${input.statut === "signe" ? "exemplaire signé reçu" : input.statut === "envoye" ? "envoyé au prestataire" : "à envoyer"}`);
    return ok(true);
  } catch (error) {
    console.error("[avoir-retenue] statut :", error);
    return fail("Le suivi de l'avoir n'a pas pu être modifié.", "DATABASE");
  }
}

/** Avoir prêt à imprimer. Refuse tant que les coordonnées fiscales obligatoires du prestataire ne sont pas toutes remplies. */
export async function getAvoirRetenueForPrint(actor: AuthUser, id: string): Promise<ActionResult<AvoirRetenueData>> {
  const info = await getAvoirRetenueInfo(actor, id);
  if (!info.success) return info;
  if (!info.data) return fail("Aucune retenue sur cette demande : pas d'avoir à imprimer.", "NOT_FOUND");
  if (info.data.manquant.length > 0) return fail(`Complétez d'abord les coordonnées du prestataire : ${info.data.manquant.join(", ")}.`, "VALIDATION");
  const request = await db.paymentRequest.findUnique({ where: { id } });
  if (!request) return fail("Demande introuvable.", "NOT_FOUND");
  const data = buildAvoirRetenue(
    { ref: request.ref, date: request.date ? toIsoDate(request.date) : null, beneficiaire: request.beneficiaire, adresse: request.adresse, montant: Number(request.montant), retenue: readRetenue(request.extra) },
    info.data.fiscal,
    info.data.avoir.creeLe,
  );
  return data ? ok(data) : fail("Aucune retenue sur cette demande : pas d'avoir à imprimer.", "NOT_FOUND");
}

/** Ligne de la liste des avoirs sur retenue (onglet « Factures d'avoir »). */
export interface AvoirRetenueRow {
  id: string;
  num: string;
  demande: string;
  prestataire: string;
  total: number;
  creeLe: string;
  statut: AvoirRetenueRecord["statut"];
  annule: boolean;
  /** Coordonnées obligatoires encore vides (impression bloquée tant que la liste n'est pas vide). */
  manquant: string[];
  canEdit: boolean;
}

/** Tous les avoirs sur retenue, du plus récent au plus ancien. */
export async function listAvoirsRetenue(actor: AuthUser): Promise<ActionResult<AvoirRetenueRow[]>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  try {
    const rows = await db.paymentRequest.findMany({ where: { extra: { path: ["avoirRetenue", "num"], string_starts_with: "AV-" } }, orderBy: [{ date: "desc" }, { num: "desc" }], take: 500 });
    const registry = await readRegistry();
    const canEdit = can(actor, "DP", "EDIT");
    const items: AvoirRetenueRow[] = [];
    for (const row of rows) {
      const avoir = readAvoirRetenue(row.extra);
      const retenue = readRetenue(row.extra);
      if (!avoir || !retenue) continue;
      const known = readProviderFiscal(registry, row.beneficiaire);
      items.push({ id: row.id, num: avoir.num, demande: row.ref, prestataire: row.beneficiaire, total: retenue.total, creeLe: avoir.creeLe, statut: avoir.statut, annule: avoir.annule, manquant: missingFiscal({ ...known, adresse: known?.adresse || row.adresse }), canEdit });
    }
    return ok(items);
  } catch (error) {
    console.error("[avoir-retenue] liste :", error);
    return fail("Les avoirs sur retenue n'ont pas pu être chargés.", "DATABASE");
  }
}
