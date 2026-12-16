import { db } from "@/lib/db";
import { readWorkbook } from "@/lib/spreadsheet";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { CAAR_FLAGS, DEFAULT_BAREME, DEFAULT_OPTIONS, DEFAULT_RATES, analyseCaarWorkbook, messageSansAgencesInconnues, type CaarAnalysis, type CaarBareme, type CaarFlag } from "@/features/caar/services/caar-engine";
import { makeFinder, reseauSucc, type ReseauSucc, type ReseauType } from "@/features/caar/data/reseau";
import { addAgence, loadAjouts } from "@/features/caar/services/caar-reseau";
import { explainGap, type CaarGapDetail, type GapRow } from "@/features/caar/services/caar-gap";
import { logAction } from "@/features/journal/services/journal-service";
import { fail, ok, type ActionResult } from "@/types";
import { MONTHS_FR, todayIso } from "@/utils/dates";
import { formatDA } from "@/utils/format";

/** Fichier envoyé par le navigateur. */
export interface CaarFile {
  name: string;
  bytes: Uint8Array;
}

/** Production enregistrée (liste). */
export interface CaarProductionDTO {
  id: string;
  annee: number;
  mois: number;
  periodLabel: string;
  succursale: string;
  fichier: string;
  status: string;
  totals: { prime: number; allo: number; av: number; tva: number; ttc: number; n: number };
  anomalies: number;
  invoice: { num: string; ttc: number; date: string } | null;
}

/** Détail d'une production. */
export interface CaarProductionDetail extends CaarProductionDTO {
  tcd: Array<[string, number, number]>;
  products: Array<[string, string, number, number, number]>;
  kinds: Array<{ flag: string; label: string; severity: string; count: number }>;
  checks: Array<{ label: string; declared: number; ours: number; src: string }>;
  /** Détail de l'écart avec le total déclaré (null s'il n'y a pas d'écart). */
  gap: CaarGapDetail | null;
  message: string;
  /** Facture émise liée à la production (pour la rectifier et corriger le TCD), si elle existe. */
  issuedId: string | null;
  /** Corrections du TCD faites après coup (la plus récente en dernier) : qui, quand, pourquoi, et le total de prime avant / après. */
  corrections: Array<{ le: string; nom: string; motif: string; avant: number; apres: number; lignesAvant: number }>;
  anomalyLines: Array<{ line: number; agence: string; police: string; nom: string; prime: number | null; flags: string[]; basis: string }>;
  /** Agences du fichier qui ne sont pas dans la succursale (autre succursale ou code absent du réseau CAAR). */
  reseau: Array<{ agence: string; nom: string; succ: string | null; n: number; prime: number }>;
}

function obj(value: Prisma.JsonValue | unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function rate(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : fallback;
}

async function loadBareme(): Promise<CaarBareme> {
  const setting = await db.setting.findUnique({ where: { key: "caar" } });
  const bareme = obj(obj(setting?.value).bareme);
  const prices = obj(bareme.prices);
  const options = obj(bareme.options);
  const rates = obj(bareme.rates);
  return {
    prices: { ...DEFAULT_BAREME.prices, ...Object.fromEntries(Object.entries(prices).map(([key, value]) => [key, num(value)])) },
    coefs: Array.isArray(bareme.coefs) && bareme.coefs.length === 4 ? bareme.coefs.map(num) : DEFAULT_BAREME.coefs,
    avFee: bareme.avFee !== undefined ? num(bareme.avFee) : DEFAULT_BAREME.avFee,
    options: {
      prorata: flag(options.prorata, DEFAULT_OPTIONS.prorata),
      avFull: flag(options.avFull, DEFAULT_OPTIONS.avFull),
      avAnyCoef: flag(options.avAnyCoef, DEFAULT_OPTIONS.avAnyCoef),
      palierAll: flag(options.palierAll, DEFAULT_OPTIONS.palierAll),
      feeAll: flag(options.feeAll, DEFAULT_OPTIONS.feeAll),
    },
    rates: { allo: rate(rates.allo, DEFAULT_RATES.allo), av: rate(rates.av, DEFAULT_RATES.av), tva: rate(rates.tva, DEFAULT_RATES.tva) },
  };
}

/** Barème en vigueur (lecture : accès CAAR) et droit de modification (administrateur). */
export async function getBareme(actor: AuthUser): Promise<ActionResult<{ bareme: CaarBareme; canEdit: boolean }>> {
  const guard = requireAccess(actor, "CAARB");
  if (!guard.success) return guard;
  return ok({ bareme: await loadBareme(), canEdit: can(actor, "CAARB", "EDIT") });
}

/** Enregistre le barème et les taux (administrateur) ; `null` rétablit le barème d'origine. */
export async function saveBareme(actor: AuthUser, input: CaarBareme | null): Promise<ActionResult<CaarBareme>> {
  const guard = requireAccess(actor, "CAARB", "EDIT");
  if (!guard.success) return guard;
  const row = await db.setting.findUnique({ where: { key: "caar" } });
  const previous = obj(row?.value);
  const bareme = input ?? DEFAULT_BAREME;
  const value = JSON.parse(JSON.stringify({ ...previous, bareme, bareme_maj: { le: new Date().toISOString(), nom: actor.name } })) as Prisma.InputJsonValue;
  await db.setting.upsert({ where: { key: "caar" }, create: { key: "caar", value }, update: { value } });
  await logAction(
    actor,
    input ? "Barème CAAR modifié" : "Barème CAAR rétabli",
    input ? `Part ALLO ${round1(bareme.rates.allo * 100)} % · avance ${round1(bareme.rates.av * 100)} % · TVA ${round1(bareme.rates.tva * 100)} % · frais d'avenant ${bareme.avFee} DA` : "Valeurs d'origine",
  );
  return ok(bareme);
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

const ANOMALY_FLAGS = new Set<string>(Object.entries(CAAR_FLAGS).filter(([, info]) => info.severity !== "info").map(([flag]) => flag));

function toDTO(row: Prisma.CaarProductionGetPayload<Record<string, never>>): CaarProductionDTO {
  const payload = obj(row.payload);
  const totals = obj(payload.tot);
  const kinds = obj(obj(payload.stats).kinds);
  return {
    id: row.id,
    annee: row.annee,
    mois: row.mois,
    periodLabel: `${MONTHS_FR[row.mois - 1] ?? row.mois} ${row.annee}`,
    succursale: row.succursale,
    fichier: row.fichier,
    status: row.status,
    totals: { prime: num(totals.prime), allo: num(totals.allo), av: num(totals.av), tva: num(totals.tva), ttc: num(totals.ttc), n: num(totals.n) },
    anomalies: Object.entries(kinds).filter(([flag]) => ANOMALY_FLAGS.has(flag)).reduce((sum, [, count]) => sum + num(count), 0),
    invoice: payload.factureNum ? { num: String(payload.factureNum), ttc: num(payload.factureTTC), date: String(payload.factureDate ?? "") } : null,
  };
}

/** Productions CAAR contrôlées (par mois et succursale). */
export async function listProductions(actor: AuthUser): Promise<ActionResult<{ items: CaarProductionDTO[]; canEdit: boolean }>> {
  const guard = requireAccess(actor, "CAAR");
  if (!guard.success) return guard;
  const rows = await db.caarProduction.findMany({ orderBy: [{ annee: "desc" }, { mois: "desc" }, { succursale: "asc" }] });
  return ok({ items: rows.map(toDTO), canEdit: can(actor, "CAAR", "EDIT") });
}

/** Recalcule le détail d'écart à partir du contrôle enregistré (total déclaré et lignes du fichier). */
function buildGap(payload: Record<string, unknown>, chunks: Array<{ rows: Prisma.JsonValue }>): CaarGapDetail | null {
  const check = Array.isArray(payload.checks) ? obj(payload.checks[0]) : {};
  if (check.declared === undefined) return null;
  const line = Number(/ligne (\d+)/i.exec(String(check.src ?? ""))?.[1]);
  const rows: GapRow[] = [];
  for (const chunk of chunks) {
    if (!Array.isArray(chunk.rows)) continue;
    for (const raw of chunk.rows as unknown[]) {
      if (!Array.isArray(raw)) continue;
      rows.push({ line: num(raw[0]), agence: String(raw[1] ?? ""), police: String(raw[2] ?? ""), nom: String(raw[3] ?? ""), prime: raw[9] === null || raw[9] === undefined ? null : num(raw[9]), include: Number(raw[10]) === 1, flags: String(raw[11] ?? "").split(",").filter(Boolean) });
    }
  }
  return explainGap(rows, num(check.declared), Number.isFinite(line) ? line : null, num(check.ours));
}

/** Détail d'une production : TCD, produits, anomalies, message à la succursale. */
export async function getProduction(actor: AuthUser, id: string): Promise<ActionResult<CaarProductionDetail & { canEdit: boolean; canBill: boolean }>> {
  const guard = requireAccess(actor, "CAAR");
  if (!guard.success) return guard;
  const row = await db.caarProduction.findUnique({ where: { id }, include: { chunks: { orderBy: { k: "asc" } } } });
  if (!row) return fail("Production introuvable.", "NOT_FOUND");
  const payload = obj(row.payload);
  const kinds = obj(obj(payload.stats).kinds);
  const anomalies = Array.isArray(payload.anomalies) ? payload.anomalies : [];
  return ok({
    ...toDTO(row),
    tcd: Array.isArray(payload.tcd) ? (payload.tcd as Array<[string, number, number]>).map((entry) => [String(entry[0]), num(entry[1]), num(entry[2])] as [string, number, number]) : [],
    products: Array.isArray(payload.prod) ? (payload.prod as unknown[][]).map((entry) => [String(entry[0]), String(entry[1]), num(entry[2]), num(entry[3]), num(entry[4])] as [string, string, number, number, number]) : [],
    kinds: Object.entries(kinds).map(([flag, count]) => {
      const info = CAAR_FLAGS[flag as CaarFlag];
      return { flag, label: info?.label ?? flag, severity: info?.severity ?? "info", count: num(count) };
    }),
    checks: Array.isArray(payload.checks) ? payload.checks.map((check) => ({ label: String(obj(check).label ?? ""), declared: num(obj(check).declared), ours: num(obj(check).ours), src: String(obj(check).src ?? "") })) : [],
    gap: buildGap(payload, row.chunks),
    message: messageSansAgencesInconnues(String(payload.message ?? "")),
    issuedId: payload.factureId ? ((await db.issuedInvoice.findFirst({ where: { invoiceLegacyId: String(payload.factureId) }, select: { id: true } }))?.id ?? null) : null,
    corrections: (Array.isArray(payload.history) ? payload.history : []).map(obj).filter((entry) => entry.type === "tcd").map((entry) => ({
      le: String(entry.le ?? ""),
      nom: String(entry.nom ?? ""),
      motif: String(entry.motif ?? ""),
      avant: num(obj(entry.tot).prime),
      apres: num(obj(entry.apres).prime),
      lignesAvant: Array.isArray(entry.tcd) ? entry.tcd.length : 0,
    })),
    reseau: (Array.isArray(payload.reseau) ? payload.reseau : []).map((entry) => {
      const item = obj(entry);
      return { agence: String(item.agence ?? ""), nom: String(item.nom ?? ""), succ: typeof item.succ === "string" ? item.succ : null, n: num(item.n), prime: num(item.prime) };
    }),
    anomalyLines: anomalies.map((entry) => {
      const item = obj(entry);
      return {
        line: num(item.line),
        agence: String(item.agence ?? ""),
        police: String(item.police ?? ""),
        nom: String(item.nom ?? ""),
        prime: item.prime === null || item.prime === undefined ? null : num(item.prime),
        flags: Array.isArray(item.flags) ? item.flags.map(String) : [],
        basis: String(item.basis ?? ""),
      };
    }),
    canEdit: can(actor, "CAAR", "EDIT"),
    canBill: can(actor, "FACT", "EDIT"),
  });
}

/** Résultat de l'aperçu d'un fichier (sans le détail des lignes). */
export type CaarPreview = Omit<CaarAnalysis, "records"> & { anomalies: number; gap: CaarGapDetail | null };

/** Aperçu du contrôle d'un fichier (sans enregistrement). */
export async function previewProduction(actor: AuthUser, file: CaarFile): Promise<ActionResult<CaarPreview>> {
  const guard = requireAccess(actor, "CAAR", "EDIT");
  if (!guard.success) return guard;
  let sheets;
  try {
    sheets = readWorkbook(file.bytes);
  } catch (error) {
    console.error("[caar] lecture :", error);
    return fail(`Le fichier « ${file.name} » n'a pas pu être lu.`, "VALIDATION");
  }
  const analysis = analyseCaarWorkbook(sheets, file.name, await loadBareme(), Number(todayIso().slice(0, 4)), undefined, await loadAjouts());
  if (!analysis) return fail("Colonnes non reconnues : il faut au moins le code agence, la prime et la police, le nom ou l'immatriculation.", "VALIDATION");
  const { records, ...rest } = analysis;
  const gap = explainGap(records, analysis.declared?.prime ?? null, analysis.declared?.line ?? null, analysis.totals.prime);
  return ok({ ...rest, gap, anomalies: records.filter((record) => record.flags.some((flag) => ANOMALY_FLAGS.has(flag))).length });
}

/**
 * Contrôle et enregistre un fichier de production d'une succursale pour un mois.
 * Un nouveau dépôt pour le même mois et la même succursale remplace le précédent (version suivante).
 */
export async function saveProduction(actor: AuthUser, file: CaarFile, override: { annee: number; mois: number; succursale: string }): Promise<ActionResult<{ id: string }>> {
  const guard = requireAccess(actor, "CAAR", "EDIT");
  if (!guard.success) return guard;
  let sheets;
  try {
    sheets = readWorkbook(file.bytes);
  } catch (error) {
    console.error("[caar] lecture :", error);
    return fail(`Le fichier « ${file.name} » n'a pas pu être lu.`, "VALIDATION");
  }
  const analysis = analyseCaarWorkbook(sheets, file.name, await loadBareme(), override.annee, override.succursale, await loadAjouts());
  if (!analysis) return fail("Colonnes non reconnues : il faut au moins le code agence, la prime et la police, le nom ou l'immatriculation.", "VALIDATION");
  const legacyId = `caar-${override.succursale.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${override.annee}-${String(override.mois).padStart(2, "0")}`;
  const existing = await db.caarProduction.findUnique({ where: { legacyId } });
  const previousPayload = obj(existing?.payload);
  const anomalies = analysis.records.filter((record) => record.flags.some((flag) => ANOMALY_FLAGS.has(flag) || flag === "TOTAL"));
  const payload: Record<string, unknown> = {
    annee: override.annee,
    mois: override.mois,
    succ: override.succursale,
    fichier: file.name,
    onglet: analysis.sheet,
    tcd: analysis.tcd,
    prod: analysis.products,
    tot: analysis.totals,
    stats: analysis.stats,
    rates: (await loadBareme()).rates,
    checks: analysis.declared ? [{ label: "Prime nette", declared: analysis.declared.prime, ours: analysis.totals.prime, src: `Ligne de total du fichier (ligne ${analysis.declared.line})` }] : [],
    message: analysis.message,
    reseau: analysis.agences.filter((entry) => entry.succ === null || entry.succ !== reseauSucc(override.succursale)).map((entry) => ({ agence: entry.agence, nom: entry.nom, succ: entry.succ, n: entry.n, prime: entry.prime })),
    anomalies: anomalies.slice(0, 500).map((record) => ({ line: record.line, agence: record.agence, police: record.police, nom: record.nom, prime: record.prime, flags: record.flags, basis: record.basis })),
    version: (Number(previousPayload.version ?? 0) || 0) + 1,
    history: [...(Array.isArray(previousPayload.history) ? previousPayload.history : []), ...(existing ? [{ fichier: existing.fichier, tot: previousPayload.tot, le: existing.updatedAt.toISOString() }] : [])].slice(-10),
    maj: { le: new Date().toISOString(), nom: actor.name, par: actor.id },
    ...(previousPayload.factureNum ? { factureId: previousPayload.factureId, factureNum: previousPayload.factureNum, factureTTC: previousPayload.factureTTC, factureDate: previousPayload.factureDate } : {}),
  };
  const rows = analysis.records.map((record) => [record.line, record.agence, record.police, record.nom, record.immat, record.effet, record.echeance, record.formule, record.product ?? "", record.prime, record.include ? 1 : 0, record.flags.join(",")]);
  const saved = await db.$transaction(async (tx) => {
    const production = existing
      ? await tx.caarProduction.update({ where: { id: existing.id }, data: { annee: override.annee, mois: override.mois, succursale: override.succursale, fichier: file.name, status: previousPayload.factureNum ? "facture" : "controle", payload: payload as Prisma.InputJsonObject } })
      : await tx.caarProduction.create({ data: { legacyId, annee: override.annee, mois: override.mois, succursale: override.succursale, fichier: file.name, status: "controle", payload: payload as Prisma.InputJsonObject } });
    await tx.caarProductionChunk.deleteMany({ where: { productionId: production.id } });
    const chunkSize = 1000;
    for (let index = 0; index * chunkSize < rows.length; index += 1) {
      await tx.caarProductionChunk.create({ data: { productionId: production.id, k: index, rows: rows.slice(index * chunkSize, (index + 1) * chunkSize) as Prisma.InputJsonValue } });
    }
    return production;
  });
  await logAction(actor, "Contrôle production CAAR", `${override.succursale} ${MONTHS_FR[override.mois - 1] ?? override.mois} ${override.annee} – ${analysis.totals.n} polices – prime ${formatDA(analysis.totals.prime)} – TTC ${formatDA(analysis.totals.ttc)}`);
  return ok({ id: saved.id });
}

/** Agence à ajouter au réseau depuis le détail d'une production. */
export interface AddAgenceToProduction {
  productionId: string;
  code: string;
  succ: ReseauSucc;
  type: ReseauType;
  directeur: string;
}

/**
 * Ajoute au réseau CAAR une agence absente d'une production déjà contrôlée, puis met la production à jour : l'agence est reconnue,
 * ses lignes ne sont plus marquées « agence absente » et la ligne correspondante disparaît du message à la succursale.
 */
export async function addAgenceToProduction(actor: AuthUser, input: AddAgenceToProduction): Promise<ActionResult<{ id: string }>> {
  const guard = requireAccess(actor, "CAAR", "EDIT");
  if (!guard.success) return guard;
  const row = await db.caarProduction.findUnique({ where: { id: input.productionId }, include: { chunks: true } });
  if (!row) return fail("Production introuvable.", "NOT_FOUND");
  const added = await addAgence(actor, { code: input.code, succ: input.succ, type: input.type, directeur: input.directeur, adresse: "", wilaya: "", fichier: row.fichier });
  if (!added.success && added.code !== "CONFLICT") return added;
  try {
    const find = makeFinder(await loadAjouts());
    const payload = obj(row.payload);
    const own = reseauSucc(row.succursale);
    const reseau = (Array.isArray(payload.reseau) ? payload.reseau : []).map(obj);
    const resolved = reseau.filter((entry) => entry.succ === null && find(String(entry.agence ?? "")));
    const kept = reseau
      .map((entry) => {
        const known = find(String(entry.agence ?? ""));
        return known ? { ...entry, succ: known.succ, nom: known.directeur } : entry;
      })
      .filter((entry) => entry.succ === null || entry.succ !== own);
    const lines = resolved.reduce((sum, entry) => sum + num(entry.n), 0);
    const stats = obj(payload.stats);
    const kinds = { ...obj(stats.kinds) } as Record<string, unknown>;
    if (lines > 0 && kinds.AG_INCONNUE !== undefined) {
      const left = num(kinds.AG_INCONNUE) - lines;
      if (left > 0) kinds.AG_INCONNUE = left;
      else delete kinds.AG_INCONNUE;
    }
    const codes = new Set(resolved.map((entry) => String(entry.agence ?? "")));
    const nextPayload = { ...payload, reseau: kept, stats: { ...stats, kinds }, message: messageSansAgencesInconnues(String(payload.message ?? "")) };
    await db.$transaction(async (tx) => {
      await tx.caarProduction.update({ where: { id: row.id }, data: { payload: JSON.parse(JSON.stringify(nextPayload)) as Prisma.InputJsonObject } });
      for (const chunk of row.chunks) {
        const rows = Array.isArray(chunk.rows) ? (chunk.rows as unknown as unknown[][]) : [];
        const next = rows.map((line) => {
          const flagText = line[11];
          if (!codes.has(String(line[1] ?? "")) || typeof flagText !== "string") return line;
          const flags = flagText.split(",").filter((entry) => entry && entry !== "AG_INCONNUE");
          const known = find(String(line[1]));
          if (known && own && known.succ !== own) flags.push("AG_AUTRE_SUCC");
          return [...line.slice(0, 11), flags.join(","), ...line.slice(12)];
        });
        await tx.caarProductionChunk.update({ where: { id: chunk.id }, data: { rows: next as Prisma.InputJsonValue } });
      }
    });
    await logAction(actor, "Production CAAR : agence rattachée au réseau", `${row.succursale} ${MONTHS_FR[row.mois - 1] ?? row.mois} ${row.annee} – agence ${input.code}`);
    return ok({ id: row.id });
  } catch (error) {
    console.error("[caar] mise à jour de la production :", error);
    return fail("L'agence est ajoutée au réseau, mais la production n'a pas pu être mise à jour : refaites le contrôle du fichier.", "DATABASE");
  }
}
