import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { findDuplicates, type DuplicateCandidate, type DuplicateGroup } from "@/features/invoices/lib/duplicates";
import { reuseWhileInvoicesUnchanged } from "@/features/invoices/services/invoice-stamp";
import { notifyAdmins } from "@/features/system/services/admin-notices";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";

const IGNORED_KEY = "doublons:ignores";
const day = (d: Date | null): string => (d ? d.toISOString().slice(0, 10) : "");

/** Doublons possibles parmi les factures fournisseurs, avec le droit de suppression de la personne connectée. */
export interface DuplicatesView {
  groups: DuplicateGroup[];
  canDelete: boolean;
  canEdit: boolean;
  isAdmin: boolean;
  /** Nombre de groupes écartés par « Ce n'est pas un doublon ». */
  ignoredCount: number;
}

async function loadCandidates(withPayroll: boolean): Promise<DuplicateCandidate[]> {
  const rows = await db.invoice.findMany({
    where: { sens: "DEBIT", status: { not: "ANNULE" }, archived: false, ...(withPayroll ? {} : { payroll: false }) },
    select: { id: true, numero: true, tiers: true, libelle: true, montant: true, status: true, dateFacture: true, dateOperation: true, origine: true, createdAt: true, paymentRefs: true },
  });
  return rows.map((r) => ({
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
    liee: Array.isArray(r.paymentRefs) && r.paymentRefs.length > 0,
  }));
}

/**
 * Liste les doublons possibles des factures fournisseurs (lecture seule).
 * `menu` : appel fait à chaque page pour la pastille et le bandeau, qui ne relit les factures que si l'une d'elles a changé.
 */
export async function listDuplicates(actor: AuthUser, opts: { menu?: boolean } = {}): Promise<ActionResult<DuplicatesView>> {
  const guard = requireAccess(actor, "FFOUR");
  if (!guard.success) return guard;
  try {
    const withPayroll = can(actor, "RH");
    const candidates = opts.menu ? await reuseWhileInvoicesUnchanged(`doublons|${withPayroll}`, () => loadCandidates(withPayroll)) : await loadCandidates(withPayroll);
    const ignored = await readIgnored();
    const canEdit = can(actor, "FFOUR", "EDIT");
    return ok({ groups: findDuplicates(candidates, new Set(ignored)), canDelete: canEdit && can(actor, "A_SUPPR", "EDIT"), canEdit, isAdmin: actor.isAdmin, ignoredCount: ignored.length });
  } catch (error) {
    console.error("[factures] recherche des doublons :", error);
    return fail("Les doublons n'ont pas pu être recherchés.", "DATABASE");
  }
}

async function readIgnored(): Promise<string[]> {
  const row = await db.setting.findUnique({ where: { key: IGNORED_KEY } });
  const value = row?.value;
  const items = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).keys : null;
  return Array.isArray(items) ? items.map(String) : [];
}

/** Écarte un groupe de la liste : « Ce n'est pas un doublon ». La décision est journalisée et se défait avec `restoreDuplicates`. */
export async function ignoreDuplicateGroup(actor: AuthUser, input: { key: string; label: string }): Promise<ActionResult<true>> {
  const guard = requireAccess(actor, "FFOUR", "EDIT");
  if (!guard.success) return guard;
  try {
    const keys = await readIgnored();
    if (!keys.includes(input.key)) keys.push(input.key);
    await db.setting.upsert({ where: { key: IGNORED_KEY }, create: { key: IGNORED_KEY, value: { keys } }, update: { value: { keys } } });
    await logAction(actor, "Doublon écarté", `${input.label} : indiqué comme n'étant pas un doublon`);
    return ok(true);
  } catch (error) {
    console.error("[factures] doublon écarté :", error);
    return fail("Le groupe n'a pas pu être écarté.", "DATABASE");
  }
}

/** Remet dans la liste tous les groupes précédemment écartés (administrateur). */
export async function restoreDuplicates(actor: AuthUser): Promise<ActionResult<true>> {
  const guard = requireAccess(actor, "FFOUR", "EDIT");
  if (!guard.success) return guard;
  try {
    await db.setting.upsert({ where: { key: IGNORED_KEY }, create: { key: IGNORED_KEY, value: { keys: [] } }, update: { value: { keys: [] } } });
    await logAction(actor, "Doublons écartés remis dans la liste", "Tous les groupes écartés sont de nouveau proposés");
    return ok(true);
  } catch (error) {
    console.error("[factures] remise des doublons :", error);
    return fail("Les groupes n'ont pas pu être remis dans la liste.", "DATABASE");
  }
}

/** Clés des groupes de doublons à régler (une facture au moins reste à payer) : instantané pris avant un import. */
export async function urgentDuplicateKeys(actor: AuthUser): Promise<Set<string>> {
  const view = await listDuplicates(actor);
  return new Set(view.success ? view.data.groups.filter((g) => g.urgent).map((g) => g.key) : []);
}

/** Après un import : prévient les administrateurs si des doublons à régler sont apparus (sans jamais bloquer l'import). */
export async function notifyNewDuplicates(actor: AuthUser, before: ReadonlySet<string>, source: string): Promise<void> {
  try {
    const view = await listDuplicates(actor);
    if (!view.success) return;
    const fresh = view.data.groups.filter((g) => g.urgent && !before.has(g.key));
    if (!fresh.length) return;
    await notifyAdmins({
      titre: `${fresh.length} doublon(s) possible(s) créé(s) par ${source}`,
      lignes: [...fresh.slice(0, 8).map((g) => `${g.tiers} : ${g.reason}`), ...(fresh.length > 8 ? [`… et ${fresh.length - 8} autre(s)`] : []), "À vérifier dans Factures fournisseurs > Doublons."],
      par: actor.name,
    });
  } catch (error) {
    console.error("[factures] alerte doublons après import :", error);
  }
}
