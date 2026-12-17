import { db } from "@/lib/db";
import { readWorkbook, writeWorkbook } from "@/lib/spreadsheet";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import type { Prisma } from "@/generated/prisma/client";
import { annexeTotals, dossierKey, parsePassifSheet, splitAlreadyBilled, type AlreadyBilled, type PassifDossier } from "@/features/billing/lib/passif-annexe";
import { fail, ok, type ActionResult } from "@/types";

/** Aperçu d'un détail Excel importé : dossiers à refacturer, dossiers déjà refacturés ailleurs, contrôle du total. */
export interface PassifPreview {
  fresh: PassifDossier[];
  already: AlreadyBilled[];
  nb: number;
  ht: number;
  fileTotal: number | null;
  /** Vrai si le total du fichier correspond à la somme des lignes (ou si le fichier n'indique pas de total). */
  controlOk: boolean;
  periode: string;
  facture: string;
  warnings: string[];
}

const record = (value: Prisma.JsonValue | undefined): Record<string, Prisma.JsonValue> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Prisma.JsonValue>) : {};

/**
 * Dossiers déjà refacturés dans les annexes des refacturations de passifs CAAR : clé du dossier → n° de la facture qui le porte.
 * `exceptIssuedId` : facture en cours de rectification (ses propres dossiers ne comptent pas).
 */
export async function billedPassifDossiers(exceptIssuedId?: string): Promise<Map<string, string>> {
  const docs = await db.issuedInvoice.findMany({ where: { client: "CAAR" }, select: { id: true, num: true, payload: true } });
  const billed = new Map<string, string>();
  for (const doc of docs) {
    if (doc.id === exceptIssuedId) continue;
    const payload = record(doc.payload);
    if (payload.preset !== "r_passif" || !Array.isArray(payload.annexe)) continue;
    for (const item of payload.annexe) {
      const dos = String(record(item as Prisma.JsonValue).dos ?? "");
      if (dos && !billed.has(dossierKey(dos))) billed.set(dossierKey(dos), doc.num);
    }
  }
  return billed;
}

/** Lit un détail Excel de refacturation de passifs et indique ce qui a déjà été refacturé (rien n'est enregistré). */
export async function previewPassifAnnexe(actor: AuthUser, bytes: Uint8Array, exceptIssuedId?: string): Promise<ActionResult<PassifPreview>> {
  const guard = requireAccess(actor, "FACT", "EDIT");
  if (!guard.success) return guard;
  let parsed: ReturnType<typeof parsePassifSheet> | null = null;
  try {
    for (const sheet of readWorkbook(bytes)) {
      const candidate = parsePassifSheet(sheet.rows);
      if (candidate.dossiers.length > 0) {
        parsed = candidate;
        break;
      }
      parsed ??= candidate;
    }
  } catch {
    return fail("Ce fichier n'a pas pu être lu : utilisez le détail Excel de la refacturation.", "VALIDATION");
  }
  if (!parsed || parsed.dossiers.length === 0) return fail(parsed?.warnings[0] ?? "Aucun dossier trouvé dans ce fichier.", "VALIDATION");
  const { fresh, already } = splitAlreadyBilled(parsed.dossiers, await billedPassifDossiers(exceptIssuedId));
  const totals = annexeTotals(parsed.dossiers);
  return ok({
    fresh,
    already,
    nb: totals.nb,
    ht: totals.ht,
    fileTotal: parsed.fileTotal,
    controlOk: parsed.fileTotal === null || Math.abs(parsed.fileTotal - totals.ht) < 0.005,
    periode: parsed.periode,
    facture: parsed.facture,
    warnings: parsed.warnings,
  });
}

/**
 * Contrôle avant enregistrement : l'annexe d'une refacturation de passifs ne doit contenir aucun dossier déjà refacturé,
 * et son total doit être celui de la facture. Renvoie le message d'erreur, ou null si tout est bon.
 */
export async function checkPassifAnnexe(annexe: readonly PassifDossier[], htFacture: number, exceptIssuedId?: string): Promise<string | null> {
  if (annexe.length === 0) return null;
  const { already } = splitAlreadyBilled(annexe, await billedPassifDossiers(exceptIssuedId));
  if (already.length > 0) {
    const sample = already.slice(0, 3).map((item) => `${item.dos} (déjà sur ${item.facture})`).join(", ");
    return `${already.length} dossier${already.length > 1 ? "s ont" : " a"} déjà été refacturé${already.length > 1 ? "s" : ""} : ${sample}${already.length > 3 ? "…" : ""}. Retirez-les de l'annexe.`;
  }
  const totals = annexeTotals(annexe);
  if (Math.abs(totals.ht - htFacture) >= 0.005) return `Le total HT de l'annexe (${totals.ht.toFixed(2)} DA) ne correspond pas à la facture (${htFacture.toFixed(2)} DA).`;
  return null;
}

/** Excel du détail rattaché à une facture de refacturation de passifs (mêmes colonnes que le fichier importé, avec le total). */
export async function exportPassifAnnexe(actor: AuthUser, issuedId: string): Promise<ActionResult<{ name: string; bytes: Uint8Array }>> {
  const guard = requireAccess(actor, "FACT");
  if (!guard.success) return guard;
  const doc = await db.issuedInvoice.findUnique({ where: { id: issuedId }, select: { num: true, payload: true } });
  if (!doc) return fail("Facture introuvable.", "NOT_FOUND");
  const payload = record(doc.payload);
  const items = Array.isArray(payload.annexe) ? payload.annexe.map((entry) => record(entry as Prisma.JsonValue)) : [];
  if (items.length === 0) return fail("Cette facture n'a pas de détail rattaché.", "NOT_FOUND");
  const text = (value: Prisma.JsonValue | undefined): string => (typeof value === "string" ? value : value === undefined || value === null ? "" : String(value));
  const amount = (value: Prisma.JsonValue | undefined): number => Number(value) || 0;
  const header = ["N°", "N° dossier", "Date d'ouverture", "N° police", "Agence", "Succursale", "Immatriculation", "Assuré", "Véhicule", "Nature", "Wilaya survenance", "Commune survenance", "Wilaya destination", "Commune destination", "Prestation", "KM", "Montant HT (DA)"];
  const body = items.map((item, index) => [index + 1, text(item.dos), text(item.dt), text(item.pol), text(item.ag), text(item.succ), text(item.mat), text(item.nom), text(item.veh), text(item.nat), text(item.ws), text(item.cs), text(item.wd), text(item.cd), text(item.pres), amount(item.km), amount(item.ht)]);
  const total = Math.round(items.reduce((sum, item) => sum + amount(item.ht), 0) * 100) / 100;
  const bytes = writeWorkbook(
    [
      {
        name: "Détail",
        rows: [[`Facture ${doc.num} — détail des dossiers refacturés`], [], header, ...body, [], ["TOTAL", null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, total]],
        widths: [5, 12, 14, 14, 9, 16, 16, 22, 18, 12, 16, 16, 16, 16, 22, 7, 16],
        moneyCols: [16],
      },
    ],
    { author: "FELLAHI Riad", title: `Détail ${doc.num}` },
  );
  return ok({ name: `Detail_${doc.num.replace(/[^A-Za-z0-9-]/g, "_")}.xlsx`, bytes });
}

/** Vrai si la facture émise porte un détail de dossiers (refacturation de passifs) téléchargeable en Excel. */
export async function hasPassifAnnexe(actor: AuthUser, issuedId: string): Promise<boolean> {
  if (!requireAccess(actor, "FACT").success) return false;
  const doc = await db.issuedInvoice.findUnique({ where: { id: issuedId }, select: { payload: true } });
  const payload = record(doc?.payload);
  return payload.preset === "r_passif" && Array.isArray(payload.annexe) && payload.annexe.length > 0;
}
