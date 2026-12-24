import { db } from "@/lib/db";
import type { Prisma, PaymentRequest } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import {
  buildAvoirRetenue,
  contenuChanges,
  contenuTotal,
  effectiveContenu,
  missingFiscal,
  providerFiscalKey,
  readAvoirRetenue,
  readProviderFiscal,
  type AvoirContenu,
  type AvoirRetenueData,
  type AvoirRetenueInfo,
  type AvoirRetenueRecord,
  type AvoirVersion,
  type ProviderFiscal,
} from "@/features/payment-requests/lib/avoir-retenue";
import { readRetenue } from "@/features/payment-requests/lib/retenue";
import type { AvoirContenuInput, AvoirRetenueStatusInput } from "@/features/payment-requests/schemas";
import { fail, ok, type ActionResult } from "@/types";
import { round2 } from "@/utils/amounts";

/** Clé du registre des coordonnées fiscales des prestataires (réutilisées d'un avoir à l'autre). */
const REGISTRY_KEY = "prestataires-fiscal";

async function readRegistry(): Promise<unknown> {
  const row = await db.setting.findUnique({ where: { key: REGISTRY_KEY } });
  return row?.value ?? {};
}

function extraOf(request: PaymentRequest): Record<string, unknown> {
  return request.extra && typeof request.extra === "object" && !Array.isArray(request.extra) ? { ...(request.extra as Record<string, unknown>) } : {};
}

function infoOf(request: PaymentRequest, avoir: AvoirRetenueRecord, registry: unknown): AvoirRetenueInfo {
  const contenu = effectiveContenu(avoir, { beneficiaire: request.beneficiaire, adresse: request.adresse, retenue: readRetenue(request.extra) }, readProviderFiscal(registry, request.beneficiaire));
  return { avoir, contenu, manquant: missingFiscal(contenu.fiscal) };
}

/** Avoir sur retenue d'une demande (null s'il n'y a pas de retenue) : contenu en vigueur, historique et coordonnées manquantes. */
export async function getAvoirRetenueInfo(actor: AuthUser, id: string): Promise<ActionResult<AvoirRetenueInfo | null>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const avoir = readAvoirRetenue(request.extra);
    if (!avoir || avoir.annule) return ok(null);
    return ok(infoOf(request, avoir, await readRegistry()));
  } catch (error) {
    console.error("[avoir-retenue] lecture :", error);
    return fail("L'avoir de cette demande n'a pas pu être chargé.", "DATABASE");
  }
}

/**
 * Enregistre l'avoir modifié (numéro, date, prestataire, coordonnées, dossiers). La version précédente est gardée dans l'historique.
 * Les coordonnées fiscales sont aussi retenues pour les prochains avoirs du même prestataire.
 */
export async function saveAvoirContenu(actor: AuthUser, input: AvoirContenuInput): Promise<ActionResult<AvoirRetenueInfo | null>> {
  const guard = requireAccess(actor, "DP", "EDIT");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id: input.id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const avoir = readAvoirRetenue(request.extra);
    if (!avoir || avoir.annule) return fail("Cette demande n'a pas d'avoir en cours.", "VALIDATION");
    const registry = { ...((await readRegistry()) as Record<string, unknown>) };
    const before = infoOf(request, avoir, registry).contenu;
    const fiscal: ProviderFiscal = { adresse: input.adresse, tel: input.tel, rc: input.rc, nif: input.nif, ai: input.ai };
    const after: AvoirContenu = { num: input.num, date: input.date, lieu: input.lieu, prestataire: input.prestataire, fiscal, lignes: input.lignes.map((line) => ({ dossier: line.dossier, facture: line.facture, date: line.date, montant: round2(line.montant) })) };
    const changes = contenuChanges(before, after);
    if (changes.length === 0) return ok(infoOf(request, avoir, registry));
    const version: AvoirVersion = { le: new Date().toISOString(), par: actor.name, action: `Modifié : ${changes.join(", ")}`, avant: before };
    const next: AvoirRetenueRecord = { ...avoir, contenu: after, historique: [version, ...avoir.historique] };
    await db.paymentRequest.update({ where: { id: request.id }, data: { extra: { ...extraOf(request), avoirRetenue: next } as unknown as Prisma.InputJsonObject } });
    if (fiscal.adresse || fiscal.rc || fiscal.nif) {
      registry[providerFiscalKey(request.beneficiaire)] = fiscal;
      await db.setting.upsert({ where: { key: REGISTRY_KEY }, create: { key: REGISTRY_KEY, value: registry as Prisma.InputJsonObject }, update: { value: registry as Prisma.InputJsonObject } });
    }
    await logAction(actor, "Modification d'un avoir sur retenue", `${avoir.num} – ${after.prestataire} : ${changes.join(", ")} (total ${contenuTotal(after)} DA)`);
    return ok(infoOf(request, next, registry));
  } catch (error) {
    console.error("[avoir-retenue] modification :", error);
    return fail("L'avoir n'a pas pu être enregistré.", "DATABASE");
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
    await db.paymentRequest.update({ where: { id: request.id }, data: { extra: { ...extraOf(request), avoirRetenue: { ...avoir, statut: input.statut } } as unknown as Prisma.InputJsonObject } });
    await logAction(actor, "Suivi d'un avoir sur retenue", `${avoir.num} – ${request.beneficiaire} : ${input.statut === "signe" ? "exemplaire signé reçu" : input.statut === "envoye" ? "envoyé au prestataire" : "à envoyer"}`);
    return ok(true);
  } catch (error) {
    console.error("[avoir-retenue] statut :", error);
    return fail("Le suivi de l'avoir n'a pas pu être modifié.", "DATABASE");
  }
}

/**
 * Avoir prêt à imprimer, autant de fois que nécessaire. `version` (0 = la plus récente) imprime une ancienne version de l'historique.
 * La version en vigueur reste bloquée tant que l'adresse, le RC et le NIF du prestataire ne sont pas tous remplis.
 */
export async function getAvoirRetenueForPrint(actor: AuthUser, id: string, version?: number): Promise<ActionResult<AvoirRetenueData>> {
  const guard = requireAccess(actor, "DP");
  if (!guard.success) return guard;
  try {
    const request = await db.paymentRequest.findUnique({ where: { id } });
    if (!request) return fail("Demande introuvable.", "NOT_FOUND");
    const avoir = readAvoirRetenue(request.extra);
    const retenue = readRetenue(request.extra);
    if (!avoir || avoir.annule) return fail("Aucune retenue sur cette demande : pas d'avoir à imprimer.", "NOT_FOUND");
    let contenu: AvoirContenu;
    if (version !== undefined) {
      const old = avoir.historique[version];
      if (!old) return fail("Cette version de l'avoir n'existe pas.", "NOT_FOUND");
      contenu = old.avant;
    } else {
      const info = infoOf(request, avoir, await readRegistry());
      if (info.manquant.length > 0) return fail(`Complétez d'abord les coordonnées du prestataire : ${info.manquant.join(", ")}.`, "VALIDATION");
      contenu = info.contenu;
    }
    const data = buildAvoirRetenue(contenu, { ref: request.ref, montant: Number(request.montant), retenue });
    return data ? ok(data) : fail("Cet avoir n'a aucune ligne à imprimer.", "NOT_FOUND");
  } catch (error) {
    console.error("[avoir-retenue] impression :", error);
    return fail("L'avoir n'a pas pu être préparé.", "DATABASE");
  }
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
  /** Nombre de modifications gardées dans l'historique. */
  versions: number;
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
      if (!avoir) continue;
      const info = infoOf(row, avoir, registry);
      items.push({ id: row.id, num: info.contenu.num, demande: row.ref, prestataire: info.contenu.prestataire, total: contenuTotal(info.contenu), creeLe: avoir.creeLe, statut: avoir.statut, annule: avoir.annule, versions: avoir.historique.length, manquant: info.manquant, canEdit });
    }
    return ok(items);
  } catch (error) {
    console.error("[avoir-retenue] liste :", error);
    return fail("Les avoirs sur retenue n'ont pas pu être chargés.", "DATABASE");
  }
}
