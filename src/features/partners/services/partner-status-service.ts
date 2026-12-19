import { db } from "@/lib/db";
import { requireAccess, requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { logAction } from "@/features/journal/services/journal-service";
import { parsePartnerStops, type PartnerStops } from "@/features/partners/lib/partner-status";
import { fail, ok, type ActionResult } from "@/types";
import { todayIso } from "@/utils/dates";

const KEY = "partners:arretes";

/** Partenaires arrêtés (lecture libre pour le code serveur : avertissements, avances automatiques). */
export async function readPartnerStops(): Promise<PartnerStops> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return parsePartnerStops(row?.value);
}

/** Partenaires arrêtés, pour les écrans (accès « Partenaires »). */
export async function getPartnerStops(actor: AuthUser): Promise<ActionResult<PartnerStops>> {
  const guard = requireAccess(actor, "PART");
  if (!guard.success) return guard;
  return ok(await readPartnerStops());
}

async function save(stops: PartnerStops): Promise<void> {
  const value = JSON.parse(JSON.stringify(stops)) as never;
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Marque un partenaire comme arrêté (administrateur) : rien n'est supprimé, factures et historique restent. */
export async function stopPartner(actor: AuthUser, input: { key: string; date: string; motif: string }): Promise<ActionResult<PartnerStops>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  try {
    const stops = await readPartnerStops();
    const date = input.date || todayIso();
    stops[input.key] = { date, motif: input.motif.trim(), par: actor.name, le: new Date().toISOString() };
    await save(stops);
    await logAction(actor, "Partenaire arrêté", `${input.key} – arrêt au ${date}${input.motif.trim() ? ` (${input.motif.trim()})` : ""}`, true);
    return ok(stops);
  } catch (error) {
    console.error("[partenaires] arrêt :", error);
    return fail("L'arrêt du partenaire n'a pas pu être enregistré.", "DATABASE");
  }
}

/** Réactive un partenaire arrêté (administrateur). */
export async function reactivatePartner(actor: AuthUser, key: string): Promise<ActionResult<PartnerStops>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  try {
    const stops = await readPartnerStops();
    if (!stops[key]) return fail("Ce partenaire n'est pas arrêté.", "NOT_FOUND");
    delete stops[key];
    await save(stops);
    await logAction(actor, "Partenaire réactivé", key, true);
    return ok(stops);
  } catch (error) {
    console.error("[partenaires] réactivation :", error);
    return fail("Le partenaire n'a pas pu être réactivé.", "DATABASE");
  }
}
