import { db } from "@/lib/db";
import { readMlaDraft, type MlaDraftStored } from "@/features/mla/services/mla-store";
import { getControlSettings } from "@/features/settings/services/settings-service";
import type { Prisma } from "@/generated/prisma/client";
import { applyTcdCorrection } from "@/features/caar/lib/tcd-correction";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { ALL_CLIENTS, BRANCHES, CLIENTS, CLIENT_LABELS, DEFAULT_REFACT_CLIENT, MODELS, PRESETS, presetById, presetFits, r2, num, type BillingRow } from "@/features/billing/config";
import type { PrepareBillingInput, SaveBillingInput } from "@/features/billing/schemas";
import {
  computeBilling,
  nextCaatBdgNumbers,
  nextClientNumber,
  nextGamAbNumber,
  nextTrustBdgNumbers,
  periodLabel,
  presetRows,
  trackingLabel,
} from "@/features/billing/services/billing-calc";
import type { PassifDossier } from "@/features/billing/lib/passif-annexe";
import { checkPassifAnnexe } from "@/features/billing/services/passif-annexe-service";
import type { BillingClientInfo, BillingDraft, IssuedInvoiceDTO } from "@/features/billing/types";
import { readExtra, writeExtra } from "@/features/invoices/services/invoice-extra";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import { fail, ok, type ActionResult } from "@/types";
import { amountInWords } from "@/utils/amounts";
import { fromIsoDate, shiftIsoDate, toIsoDate, todayIso } from "@/utils/dates";
import { formatDA } from "@/utils/format";
import { alnumKey } from "@/utils/text";

const invoiceKey = (value: string): string => alnumKey(value).replace(/^(FACTURE|FACT|FAC|N)+/, "");

function obj(value: Prisma.JsonValue | undefined): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

/** Relit une facture émise (format de l'ancienne version, conservé tel quel dans `payload`). */
export function draftFromPayload(payload: Prisma.JsonValue): BillingDraft {
  const p = obj(payload);
  const cli = obj(p.cli as Prisma.JsonValue);
  const rows = Array.isArray(p.rows)
    ? p.rows.map((row) => Object.fromEntries(Object.entries(obj(row as Prisma.JsonValue)).map(([key, value]) => [key, typeof value === "boolean" ? (value ? "1" : "") : str(value)])) as BillingRow)
    : [{}];
  const details = obj(p.details as Prisma.JsonValue);
  const bdg = str(p.bdgType);
  return {
    preset: str(p.preset) || "a_hono",
    client: str(p.client) || "AUTRE",
    cli: { nom: str(cli.nom), adresse: str(cli.adresse), tel: str(cli.tel), rc: str(cli.rc), nif: str(cli.nif), nis: str(cli.nis), ai: str(cli.ai) },
    num: str(p.num),
    num2: str(p.num2),
    date: str(p.date) || todayIso(),
    objet: str(p.objet),
    per: /^\d{4}-\d{2}$/.test(str(p.per)) ? str(p.per) : "",
    perTxt: str(p.perTxt),
    succ: str(p.succ),
    bc: str(p.bc),
    origine: str(p.origine),
    destination: str(p.destination),
    details: Object.fromEntries(Object.entries(details).map(([key, value]) => [key, str(value)])),
    notes: str(p.notes),
    rows: rows.length ? rows : [{}],
    bdgType: bdg === "deb" || bdg === "fra" ? bdg : "pair",
    caarProd: str(p.caarProd),
    fromPrev: "",
    emAi: str(p.emAi),
    ...(Array.isArray(p.annexe) ? { annexe: annexeFromPayload(p.annexe) } : {}),
  };
}

/** Relit l'annexe d'une refacturation (tolérant : une ligne illisible est ignorée). */
function annexeFromPayload(value: unknown[]): PassifDossier[] {
  const out: PassifDossier[] = [];
  for (const item of value) {
    const o = obj(item as Prisma.JsonValue);
    if (!str(o.dos)) continue;
    out.push({ dos: str(o.dos), dt: str(o.dt), pol: str(o.pol), ag: str(o.ag), succ: str(o.succ), mat: str(o.mat), nom: str(o.nom), veh: str(o.veh), nat: str(o.nat), ws: str(o.ws), cs: str(o.cs), wd: str(o.wd), cd: str(o.cd), pres: str(o.pres), km: Number(o.km) || 0, ht: Number(o.ht) || 0 });
  }
  return out;
}

async function clientDefaults(client: string): Promise<BillingClientInfo> {
  const base = CLIENTS[client] ?? CLIENTS.AUTRE;
  const setting = await db.setting.findUnique({ where: { key: "facturation" } });
  const saved = obj(obj(setting?.value as Prisma.JsonValue).clients as Prisma.JsonValue)[client];
  const custom = obj(saved as Prisma.JsonValue);
  return {
    nom: str(custom.nom) || base?.nom || "",
    adresse: str(custom.adresse) || base?.adresse || "",
    tel: str(custom.tel) || base?.tel || "",
    rc: str(custom.rc) || base?.rc || "",
    nif: str(custom.nif) || base?.nif || "",
    nis: str(custom.nis) || base?.nis || "",
    ai: str(custom.ai) || base?.ai || "",
  };
}

async function usedNumbers(): Promise<string[]> {
  const [invoices, issued] = await Promise.all([
    db.invoice.findMany({ where: { sens: "CREDIT", numero: { not: "" } }, select: { numero: true, categorie: true, extra: true } }),
    db.issuedInvoice.findMany({ select: { num: true, payload: true } }),
  ]);
  const out: string[] = [];
  for (const invoice of invoices) {
    out.push(invoice.numero);
    const extra = readExtra(invoice.extra);
    if (extra.factureDebours) out.push(extra.factureDebours);
    if (extra.factureFrais) out.push(extra.factureFrais);
  }
  for (const doc of issued) {
    if (str(obj(doc.payload).kind) === "avoir") continue;
    out.push(doc.num);
    const num2 = str(obj(doc.payload).num2);
    if (num2) out.push(num2);
  }
  return out.filter(Boolean);
}

/** Numéros proposés pour un préréglage (numérotation continue, comme dans l'ancienne version). */
async function proposeNumbers(presetId: string, client: string, bdgType: BillingDraft["bdgType"], date: string): Promise<{ num: string; num2: string }> {
  const preset = presetById(presetId);
  const year = Number(date.slice(0, 4));
  const used = await usedNumbers();
  if (preset.m === "bdggam") return { num: nextGamAbNumber(year, used), num2: "" };
  if (preset.m === "bdgpair") {
    const [first, second] = client === "TRUST" ? nextTrustBdgNumbers(year, used) : nextCaatBdgNumbers(year, used.filter((value) => !/TRUST/i.test(value)));
    if (bdgType === "fra") return { num: "", num2: first };
    return { num: first, num2: bdgType === "pair" ? second : "" };
  }
  return { num: nextClientNumber((CLIENTS[client] ?? CLIENTS.AUTRE)?.prefix ?? "FA26-", year, used), num2: "" };
}

/**
 * Prépare une nouvelle facture : numéros proposés, coordonnées du client, période du mois précédent,
 * lignes reprises de la dernière facture du même modèle (montants vidés). Possibilités : dupliquer une facture,
 * ou partir d'une production CAAR contrôlée (une ligne par agence).
 */
export async function prepareDraft(actor: AuthUser, input: PrepareBillingInput): Promise<ActionResult<BillingDraft>> {
  const result = await prepareDraftBase(actor, input);
  if (!result.success) return result;
  return ok({ ...result.data, emAi: result.data.emAi || (await getControlSettings()).articleImposition });
}

async function prepareDraftBase(actor: AuthUser, input: PrepareBillingInput): Promise<ActionResult<BillingDraft>> {
  const guard = requireAccess(actor, "FACT");
  if (!guard.success) return guard;
  const today = todayIso();
  const previousMonth = shiftIsoDate(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  if (input.duplicateOf) {
    const doc = await db.issuedInvoice.findUnique({ where: { id: input.duplicateOf } });
    if (!doc) return fail("Facture à dupliquer introuvable.", "NOT_FOUND");
    const draft = draftFromPayload(doc.payload);
    const preset = presetById(draft.preset);
    const numbers = await proposeNumbers(draft.preset, draft.client, draft.bdgType, today);
    const model = MODELS[preset.m];
    return ok({
      ...draft,
      ...numbers,
      date: today,
      per: preset.m === "bdgpair" || preset.m === "bdggam" ? previousMonth : draft.per,
      perTxt: preset.m === "bdgpair" || preset.m === "bdggam" ? periodLabel(previousMonth) : draft.perTxt,
      rows: preset.m === "bdggam" ? [{}] : draft.rows.map((row) => (model && preset.m === "bdgpair" ? { ...row, nb: "", mt: "" } : row)),
      caarProd: "",
      fromPrev: doc.num,
    });
  }
  const preset = presetById(input.preset);
  const client = input.client && CLIENTS[input.client] ? input.client : preset.c === ALL_CLIENTS ? DEFAULT_REFACT_CLIENT : preset.c;
  const bdgType = input.bdgType ?? "pair";
  const numbers = await proposeNumbers(preset.id, client, bdgType, today);
  let rows = presetRows(preset);
  let notes = preset.notes ?? "";
  let succ = "";
  let fromPrev = "";
  let cli = await clientDefaults(client);
  // Une refacturation liste des dossiers propres à chaque facture : on ne reprend pas les lignes de la précédente.
  if (preset.m !== "bdgpair" && preset.m !== "bdggam" && preset.m !== "refact" && preset.m !== "tpa") {
    const previous = await db.issuedInvoice.findFirst({ where: { payload: { path: ["preset"], equals: preset.id } }, orderBy: { date: "desc" } });
    if (previous) {
      const draft = draftFromPayload(previous.payload);
      rows = draft.rows.map((row) => ({ ...row }));
      notes = draft.notes || notes;
      succ = preset.succ ? "" : draft.succ;
      cli = { ...cli, ...Object.fromEntries(Object.entries(draft.cli).filter(([, value]) => value)) };
      fromPrev = previous.num;
      if (!["mens", "qte"].includes(preset.m)) {
        const model = MODELS[preset.m];
        for (const row of rows) for (const col of model?.cols ?? []) if ((col.t === "money" && !col.calc && !col.keep) || col.clear) row[col.k] = "";
      }
    }
  }
  if (preset.m === "hono" && !/refact/i.test(preset.id + preset.lbl)) {
    const label = periodLabel(previousMonth);
    for (const row of rows) row.per = label.charAt(0) + label.slice(1).toLowerCase();
  }
  if (preset.m === "mens" && rows[1]) {
    rows[1].des = `Mensualité ${previousMonth.slice(5)}/12`;
    rows[1].per = periodLabel(previousMonth);
  }
  let mlaStored: MlaDraftStored | null = null;
  if (preset.id === "m_mla" && input.mla) {
    const stored = await readMlaDraft(input.mla);
    if (stored) {
      mlaStored = stored;
      rows = stored.rows;
      fromPrev = "";
      notes = stored.notes;
    }
  }
  let caarProd = "";
  let regulPer = "";
  let regulPerTxt = "";
  if ((preset.id === "c_regul" || preset.id === "r_regul") && input.lignes && input.succ) {
    const parsedRows = input.lignes.split(";").flatMap((part) => {
      const [label, tot, av, reg] = part.split(":");
      if (!label || [tot, av, reg].some((value) => value === undefined || Number.isNaN(Number(value)))) return [];
      return [{ succ: label.slice(0, 20), tot: moneyFr(Number(tot)), av: moneyFr(Number(av)), reg: moneyFr(Number(reg)) }];
    });
    const branch = BRANCHES[preset.id === "r_regul" ? "CAAR" : "CAAT"]?.find((entry) => entry === input.succ);
    if (branch && parsedRows.length) {
      rows = parsedRows;
      succ = branch;
      fromPrev = "";
      regulPer = input.per ?? "";
      regulPerTxt = input.perTxt ?? "";
    }
  }
  if (input.caarId) {
    const production = await db.caarProduction.findUnique({ where: { id: input.caarId } });
    if (production) {
      const payload = obj(production.payload);
      const tcd = Array.isArray(payload.tcd) ? payload.tcd : [];
      rows = tcd.map((entry) => (Array.isArray(entry) ? { ag: str(entry[0]), prime: str(entry[2]) } : { ag: "", prime: "" }));
      succ = BRANCHES.CAAR?.find((branch) => branch.toUpperCase().startsWith(production.succursale.toUpperCase().slice(0, 5))) ?? production.succursale;
      caarProd = production.id;
      const month = `${production.annee}-${String(production.mois).padStart(2, "0")}`;
      return ok({ preset: "r_succ", client: "CAAR", cli: await clientDefaults("CAAR"), ...(await proposeNumbers("r_succ", "CAAR", "pair", today)), date: today, objet: "Assistance Routière", per: month, perTxt: periodLabel(month), succ, bc: "", origine: "", destination: "", details: {}, notes: "", rows: rows.length ? rows : [{}], bdgType: "pair", caarProd, fromPrev: "" });
    }
  }
  return ok({
    preset: preset.id,
    client,
    cli,
    ...numbers,
    date: today,
    objet: preset.objet ?? "",
    per: regulPer || mlaStored?.per || previousMonth,
    perTxt: regulPerTxt || mlaStored?.perTxt || periodLabel(previousMonth),
    succ,
    bc: "",
    origine: "",
    destination: "",
    details: {},
    notes,
    rows,
    bdgType,
    caarProd,
    fromPrev,
  });
}

/** Factures émises, classées par compagnie puis par succursale (les plus récentes d'abord dans chaque groupe), avec l'état de la ligne au suivi. */
export async function listIssued(actor: AuthUser, filter: "all" | "bdg" | "gam" = "all"): Promise<ActionResult<IssuedInvoiceDTO[]>> {
  const guard = requireAccess(actor, filter === "all" ? "FACT" : "BDG");
  if (!guard.success) return guard;
  const docs = await db.issuedInvoice.findMany({ orderBy: [{ date: "desc" }, { num: "desc" }], take: 500 });
  const legacyIds = docs.map((doc) => doc.invoiceLegacyId).filter((id): id is string => Boolean(id));
  const invoices = legacyIds.length ? await db.invoice.findMany({ where: { legacyId: { in: legacyIds } }, select: { id: true, legacyId: true, status: true } }) : [];
  const byLegacy = new Map(invoices.map((invoice) => [invoice.legacyId, invoice]));
  return ok(
    docs
      .filter((doc) => str(obj(doc.payload).kind) !== "avoir")
      .map((doc) => {
        const payload = obj(doc.payload);
        const preset = presetById(str(payload.preset));
        const invoice = doc.invoiceLegacyId ? byLegacy.get(doc.invoiceLegacyId) : undefined;
        return {
          id: doc.id,
          num: doc.num,
          num2: str(payload.num2),
          client: doc.client,
          clientLabel: CLIENT_LABELS[doc.client] ?? doc.client,
          succ: str(payload.succ),
          date: toIsoDate(doc.date),
          objet: doc.objet,
          presetLabel: preset.lbl,
          perTxt: str(payload.perTxt),
          ttc: decimalToNumber(doc.ttc),
          invoiceId: invoice?.id ?? null,
          invoiceStatus: invoice?.status ?? null,
          rectifications: Number(payload.rectifiee ?? 0) || 0,
          presetModel: preset.m,
          presetId: preset.id,
        };
      })
      .filter((doc) => (filter === "bdg" ? doc.presetModel === "bdgpair" : filter === "gam" ? doc.presetModel === "bdggam" : true))
      .sort(
        (a, b) =>
          a.clientLabel.localeCompare(b.clientLabel, "fr") ||
          a.succ.localeCompare(b.succ, "fr") ||
          (b.date ?? "").localeCompare(a.date ?? "") ||
          b.num.localeCompare(a.num, "fr", { numeric: true }),
      )
      .map(({ presetModel: _model, presetId: _id, ...rest }) => rest),
  );
}

/** Facture émise complète (pour l'affichage, l'impression et la rectification). */
/** Montant au format français avec espaces (« 1 819 000,00 »). */
function moneyFr(value: number): string {
  const [int = "0", dec = "00"] = Math.abs(value).toFixed(2).split(".");
  return `${value < 0 ? "-" : ""}${int.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec}`;
}

export async function getIssued(actor: AuthUser, id: string): Promise<ActionResult<{ id: string; draft: BillingDraft; canEdit: boolean; canRectify: boolean; isAdmin: boolean; versions: number }>> {
  const guard = requireAccess(actor, "FACT");
  if (!guard.success) return guard;
  const doc = await db.issuedInvoice.findUnique({ where: { id } });
  if (!doc || str(obj(doc.payload).kind) === "avoir") return fail("Facture introuvable.", "NOT_FOUND");
  return ok({ id: doc.id, draft: draftFromPayload(doc.payload), canEdit: can(actor, "FACT", "EDIT"), canRectify: can(actor, "FACT", "EDIT") && can(actor, "A_RECT", "EDIT"), isAdmin: actor.isAdmin, versions: Number(obj(doc.payload).rectifiee ?? 0) || 0 });
}

function bdgClient(draft: BillingDraft): { cat: string; tiers: string; label: string } {
  return draft.client === "TRUST" ? { cat: "Trust BDG", tiers: "TRUST ASSURANCE", label: "Trust BDG" } : { cat: "BDG CAAT", tiers: `CAAT ${draft.succ}`, label: "BDG CAAT" };
}

const PERIOD_KIND: Readonly<Record<string, RegExp>> = { r_succ: /HONORAIRE|AVANCE|FACTURATION MOIS/i, r_regul: /R[ÉE]GUL/i };

/**
 * Garde-fou : une facture du même modèle existe déjà pour la même compagnie, la même succursale et la même période.
 * Renvoie le message à afficher, ou null. Vérifie les factures établies (si leur ligne au suivi existe encore) et, pour les
 * honoraires et régularisations CAAR, les lignes du suivi saisies sans facture établie.
 */
async function findSamePeriodInvoice(draft: BillingDraft, isBdg: boolean): Promise<string | null> {
  if (isBdg || !draft.per || !draft.succ) return null;
  const preset = presetById(draft.preset);
  if (!preset.succ) return null;
  const sameDocs = await db.issuedInvoice.findMany({
    where: { client: draft.client, AND: [{ payload: { path: ["preset"], equals: draft.preset } }, { payload: { path: ["per"], equals: draft.per } }, { payload: { path: ["succ"], equals: draft.succ } }] },
    select: { num: true, ttc: true, invoiceLegacyId: true, payload: true },
  });
  const linkedIds = sameDocs.map((doc) => doc.invoiceLegacyId).filter((id): id is string => Boolean(id));
  const alive = linkedIds.length ? new Set((await db.invoice.findMany({ where: { legacyId: { in: linkedIds } }, select: { legacyId: true } })).map((row) => row.legacyId)) : new Set<string>();
  const doc = sameDocs.find((item) => str(obj(item.payload).kind) !== "avoir" && (!item.invoiceLegacyId || alive.has(item.invoiceLegacyId)));
  let found = doc ? { num: doc.num, ttc: decimalToNumber(doc.ttc) ?? 0, status: "" } : null;
  const kind = PERIOD_KIND[draft.preset];
  if (!found && kind) {
    const lines = await db.invoice.findMany({
      where: { sens: "CREDIT", periode: draft.per, succursale: { contains: draft.succ, mode: "insensitive" }, categorie: CLIENTS[draft.client]?.cat ?? draft.client },
      select: { numero: true, montant: true, status: true, libelle: true },
    });
    const line = lines.find((item) => kind.test(item.libelle));
    if (line) found = { num: line.numero, ttc: decimalToNumber(line.montant) ?? 0, status: line.status === "REGLE" ? ", réglée" : "" };
  }
  if (!found) return null;
  return `Une facture « ${preset.lbl} » existe déjà pour ${draft.succ}, période ${draft.per} : ${found.num} (${formatDA(found.ttc)}${found.status}). Pour la corriger, utilisez « Rectifier » sur cette facture (ou un avoir si elle est encaissée) ; si elle a été créée par erreur, supprimez-la d'abord.`;
}

/**
 * Enregistre une facture : elle s'ajoute aux factures partenaires (Crédit) en attente de paiement.
 * Facture BDG : une seule ligne au suivi avec la répartition débours / frais de gestion (2 n° de facture).
 * Une facture déjà émise peut être rectifiée par un utilisateur autorisé, avec un motif (version conservée).
 */
export async function saveDraft(actor: AuthUser, input: SaveBillingInput): Promise<ActionResult<{ id: string; ttc: number }>> {
  const guard = requireAccess(actor, "FACT", "EDIT");
  if (!guard.success) return guard;
  const draft: BillingDraft = { ...input.draft, rows: input.draft.rows as BillingRow[], emAi: input.draft.emAi || (await getControlSettings()).articleImposition };
  const preset = presetById(draft.preset);
  const { totals } = computeBilling(draft);
  const isBdg = preset.m === "bdgpair";
  if (!draft.num.trim() && !(isBdg && draft.bdgType === "fra")) return fail("Indiquez le n° de facture.", "VALIDATION");
  if (isBdg && draft.bdgType !== "deb" && !draft.num2.trim()) return fail("Indiquez le n° de la facture de frais de gestion.", "VALIDATION");
  if (preset.succ && !draft.succ) return fail("Choisissez la succursale : elle figure sur la facture imprimée.", "VALIDATION");
  if (!(totals.ttc > 0)) return fail("Le total de la facture est nul : vérifiez les montants.", "VALIDATION");
  if (!draft.cli.nom || !draft.cli.nif) return fail("Coordonnées du partenaire incomplètes (raison sociale et NIF obligatoires).", "VALIDATION");
  if (preset.m === "refglob" && !draft.annexe?.length) return fail("Ce modèle garde le détail Excel dans le suivi : déposez le fichier des dossiers (bloc « Déposer le détail Excel des dossiers ») avant d'enregistrer. Sans fichier, choisissez « Refacturation … sans fichier à joindre ».", "VALIDATION");
  const annexeError = preset.m === "refglob" && draft.annexe ? await checkPassifAnnexe(draft.annexe, totals.ht, draft.client, input.issuedId) : null;
  if (annexeError) return fail(annexeError, "CONFLICT");
  const existingDoc = input.issuedId ? await db.issuedInvoice.findUnique({ where: { id: input.issuedId } }) : null;
  if (input.issuedId && !existingDoc) return fail("Facture introuvable.", "NOT_FOUND");
  if (existingDoc && str(obj(existingDoc.payload).kind) === "avoir") return fail("Un avoir ne se rectifie pas : annulez-le dans l'onglet Factures d'avoir, puis refaites-le.", "CONFLICT");
  if (existingDoc && !can(actor, "A_RECT", "EDIT")) return fail("Le droit « Rectifier une facture établie » ne vous est pas accordé.", "FORBIDDEN");
  if (existingDoc && !input.motif) return fail("Indiquez le motif de la rectification.", "VALIDATION");
  const numbers = [isBdg && draft.bdgType === "fra" ? "" : draft.num, isBdg && draft.bdgType !== "deb" ? draft.num2 : ""].filter(Boolean);
  const keys = numbers.map(invoiceKey);
  const client = CLIENTS[draft.client] ?? CLIENTS.AUTRE;
  try {
    const duplicates = await db.invoice.findMany({ where: { sens: "CREDIT", OR: numbers.map((value) => ({ numero: { contains: value.slice(-6), mode: "insensitive" as const } })) }, select: { legacyId: true, numero: true, extra: true } });
    const conflict = duplicates.find((invoice) => {
      if (existingDoc?.invoiceLegacyId === invoice.legacyId) return false;
      const extra = readExtra(invoice.extra);
      return [invoice.numero, extra.factureDebours ?? "", extra.factureFrais ?? ""].some((value) => value && keys.includes(invoiceKey(value)));
    });
    if (conflict && !existingDoc) return fail(`Le n° ${conflict.numero} existe déjà dans le suivi.`, "CONFLICT");
    if (!existingDoc) {
      const same = await findSamePeriodInvoice(draft, isBdg);
      if (same) return fail(same, "CONFLICT");
    }

    const currentInvoice = existingDoc?.invoiceLegacyId ? await db.invoice.findUnique({ where: { legacyId: existingDoc.invoiceLegacyId } }) : null;
    let invoiceData: Omit<Prisma.InvoiceUncheckedCreateInput, "legacyId">;
    if (isBdg) {
      const bc = bdgClient(draft);
      const perLabel = draft.perTxt.charAt(0).toUpperCase() + draft.perTxt.slice(1).toLowerCase();
      const debNum = draft.bdgType !== "fra" ? draft.num : (readExtra(currentInvoice?.extra ?? {}).factureDebours ?? "");
      const fraNum = draft.bdgType !== "deb" ? draft.num2 : (readExtra(currentInvoice?.extra ?? {}).factureFrais ?? "");
      const m1 = debNum.match(/(\d+)\s*BDG/i);
      const m2 = fraNum.match(/(\d+)\s*BDG/i);
      const short = debNum && fraNum ? (draft.client !== "TRUST" && m1?.[1] && m2?.[1] ? `CAAT${draft.date.slice(2, 4)}-${m1[1]}&${m2[1]}BDG` : `${debNum} & ${fraNum}`) : debNum || fraNum;
      const dossiers = draft.rows.reduce((sum, row) => sum + (num(row.nb) || 0), 0);
      const debours = draft.bdgType !== "fra" ? (totals.deb?.ttc ?? 0) : decimalToNumber(currentInvoice?.debours ?? null) ?? 0;
      const frais = draft.bdgType !== "deb" ? (totals.fra?.ttc ?? 0) : decimalToNumber(currentInvoice?.frais ?? null) ?? 0;
      invoiceData = {
        sens: "CREDIT",
        status: currentInvoice?.status ?? "EN_ATTENTE",
        categorie: bc.cat,
        tiers: bc.tiers,
        numero: short,
        libelle:
          draft.client === "TRUST"
            ? `SINISTRE BDG ${draft.perTxt.toUpperCase()}/TRUST – ${dossiers} dossier${dossiers > 1 ? "s" : ""} (frais de gestion ${formatDA(800)} HT / dossier)`
            : `SINISTRE BDG ${draft.perTxt.toUpperCase()}/CAAT-Succursale-${draft.succ.toUpperCase()}`,
        montant: r2(debours + frais),
        debours,
        frais,
        dateFacture: fromIsoDate(draft.date),
        annee: Number(draft.date.slice(0, 4)),
        nature: "Production BDG",
        classe: 7,
        periode: perLabel,
        succursale: draft.client === "TRUST" ? "" : `Succursale ${draft.succ}`,
        origine: "facturation",
        extra: writeExtra({ ...readExtra(currentInvoice?.extra ?? {}), factureDebours: debNum, factureFrais: fraNum, deboursHT: totals.deb?.ht ?? 0, fraisHT: totals.fra?.ht ?? 0 }),
        createdById: currentInvoice?.createdById ?? actor.id,
        updatedById: actor.id,
      };
    } else {
      invoiceData = {
        sens: "CREDIT",
        status: currentInvoice?.status ?? "EN_ATTENTE",
        categorie: preset.cat || client?.cat || draft.cli.nom,
        tiers: `${client?.tiers || draft.cli.nom}${draft.succ && draft.client === "CAAR" ? ` ${draft.succ.toUpperCase()}` : draft.succ && draft.client === "CAAT" ? ` ${draft.succ}` : ""}`,
        numero: draft.num,
        libelle: trackingLabel(preset, draft),
        montant: totals.ttc,
        dateFacture: fromIsoDate(draft.date),
        annee: Number(draft.date.slice(0, 4)),
        nature: preset.nature ?? "Production Assistance",
        classe: 7,
        periode: draft.per,
        succursale: draft.succ && draft.succ !== "Direction" ? `Succursale ${draft.succ}` : "",
        origine: "facturation",
        createdById: currentInvoice?.createdById ?? actor.id,
        updatedById: actor.id,
      };
    }
    const payloadBase: Record<string, unknown> = {
      ...draft,
      ht: totals.ht,
      tva: totals.tva,
      ttc: totals.ttc,
      lettres: amountInWords(isBdg && draft.bdgType === "fra" ? (totals.fra?.ttc ?? totals.ttc) : isBdg ? (totals.deb?.ttc ?? totals.ttc) : totals.ttc),
      ...(isBdg ? { lettres2: amountInWords(totals.fra?.ttc ?? 0) } : {}),
      maj: { le: new Date().toISOString(), nom: actor.name, par: actor.id },
    };
    delete payloadBase.fromPrev;
    if (existingDoc) {
      const previous = obj(existingDoc.payload);
      const versions = Array.isArray(previous.versions) ? previous.versions : [];
      payloadBase.versions = [...versions, { num: existingDoc.num, num2: str(previous.num2), ttc: decimalToNumber(existingDoc.ttc), date: toIsoDate(existingDoc.date), rows: previous.rows ?? [], motif: input.motif }].slice(-10);
      payloadBase.rectifiee = (Number(previous.rectifiee ?? 0) || 0) + 1;
      payloadBase.cree = previous.cree;
    } else {
      payloadBase.cree = payloadBase.maj;
    }
    const result = await db.$transaction(async (tx) => {
      let legacyId = currentInvoice?.legacyId ?? "";
      if (currentInvoice) {
        await tx.invoice.update({ where: { id: currentInvoice.id }, data: { ...invoiceData, status: currentInvoice.status, dateOperation: currentInvoice.dateOperation, mode: currentInvoice.mode, cheque: currentInvoice.cheque, banque: currentInvoice.banque } });
      } else {
        legacyId = `fx-${crypto.randomUUID()}`;
        await tx.invoice.create({ data: { ...invoiceData, legacyId } });
      }
      const docData = {
        num: draft.num || draft.num2,
        client: draft.client,
        date: fromIsoDate(draft.date),
        ht: totals.ht,
        tva: totals.tva,
        ttc: totals.ttc,
        objet: draft.objet,
        invoiceLegacyId: legacyId,
        payload: payloadBase as Prisma.InputJsonObject,
      };
      const doc = existingDoc
        ? await tx.issuedInvoice.update({ where: { id: existingDoc.id }, data: docData })
        : await tx.issuedInvoice.create({ data: { ...docData, legacyId: `fx-${crypto.randomUUID()}` } });
      if (draft.caarProd) {
        const production = await tx.caarProduction.findUnique({ where: { id: draft.caarProd } });
        if (production) {
          const current = obj(production.payload);
          /* Le TCD de la production suit les lignes de la facture : on ne corrige qu'à un seul endroit, avec trace (avant / après, auteur, motif). */
          const tcdRows = draft.rows.map((row) => ({ ag: str(row.ag).trim(), prime: num(row.prime) }));
          const corrected = preset.m === "caar" ? applyTcdCorrection(current, tcdRows, { le: new Date().toISOString(), nom: actor.name, par: actor.id, motif: input.motif?.trim() || (existingDoc ? "" : "Facture établie : TCD repris tel que facturé") }) : null;
          await tx.caarProduction.update({
            where: { id: production.id },
            data: { status: "facture", payload: { ...(corrected ?? current), factureId: legacyId, factureNum: draft.num, factureTTC: totals.ttc, factureDate: draft.date } as Prisma.InputJsonObject },
          });
        }
      }
      return doc;
    });
    await logAction(
      actor,
      existingDoc ? "Facture rectifiée" : "Facture établie",
      `${numbers.join(" / ")} – ${CLIENT_LABELS[draft.client] ?? draft.client} – ${formatDA(totals.ttc)}${existingDoc ? ` – motif : ${input.motif}` : ""}`,
    );
    return ok({ id: result.id, ttc: totals.ttc });
  } catch (error) {
    console.error("[facturation] enregistrement :", error);
    return fail("La facture n'a pas pu être enregistrée.", "DATABASE");
  }
}

/** Liste des préréglages d'un client (pour l'éditeur). */
export function presetsOf(client: string): Array<{ id: string; lbl: string }> {
  return PRESETS.filter((preset) => presetFits(preset, client)).map((preset) => ({ id: preset.id, lbl: preset.lbl }));
}

/**
 * Supprime une facture établie et sa ligne au suivi (si elle est encore en attente).
 * Refusé si la facture est déjà réglée : il faut d'abord la remettre en attente. Le détail est conservé au journal.
 */
export async function deleteIssued(actor: AuthUser, input: { id: string; motif: string }): Promise<ActionResult<{ num: string }>> {
  const guard = requireAccess(actor, "FACT", "EDIT");
  if (!guard.success) return guard;
  const doc = await db.issuedInvoice.findUnique({ where: { id: input.id } });
  if (!doc) return fail("Facture introuvable.", "NOT_FOUND");
  if (str(obj(doc.payload).kind) === "avoir") return fail("Un avoir ne se supprime pas : annulez-le dans l'onglet Factures d'avoir.", "CONFLICT");
  const avoirs = await db.issuedInvoice.findMany({ select: { num: true, payload: true } });
  const blocking = avoirs.find((other) => str(obj(other.payload).kind) === "avoir" && str(obj(obj(other.payload).avoir as Prisma.JsonValue).origineId) === doc.id && str(obj(obj(other.payload).avoir as Prisma.JsonValue).statut) !== "annule");
  if (blocking) return fail(`Cette facture a un avoir actif (${blocking.num}) : annulez-le d'abord.`, "CONFLICT");
  try {
    const linked = doc.invoiceLegacyId ? await db.invoice.findUnique({ where: { legacyId: doc.invoiceLegacyId } }) : null;
    if (linked && linked.status === "REGLE") return fail("Cette facture est réglée : remettez-la d'abord en attente avant de la supprimer.", "CONFLICT");
    await db.$transaction(async (tx) => {
      if (linked) await tx.invoice.delete({ where: { id: linked.id } });
      await tx.issuedInvoice.delete({ where: { id: doc.id } });
      if (doc.invoiceLegacyId) {
        const productions = await tx.caarProduction.findMany({ select: { id: true, payload: true } });
        for (const production of productions) {
          const payload = obj(production.payload);
          if (payload.factureId !== doc.invoiceLegacyId) continue;
          const { factureId: _a, factureNum: _b, factureTTC: _c, factureDate: _d, ...rest } = payload;
          await tx.caarProduction.update({ where: { id: production.id }, data: { payload: rest as Prisma.InputJsonValue, status: "controle" } });
        }
      }
    });
    await logAction(actor, "Suppression facture établie", `${doc.num} – ${doc.client} – ${formatDA(decimalToNumber(doc.ttc) ?? 0)}${input.motif ? ` – motif : ${input.motif}` : ""}`);
    return ok({ num: doc.num });
  } catch (error) {
    console.error("[facturation] suppression impossible :", error);
    return fail("La facture n'a pas pu être supprimée.", "DATABASE");
  }
}

/**
 * Pour une facture établie par la facturation (GAM, CAAT, CAAR, MLA, TRUST, refacturation…), renvoie l'identifiant de la facture émise
 * à rectifier : « Modifier » rouvre alors la facture initiale dans l'éditeur complet (client, lignes, montants, dates, numéros), au lieu
 * du formulaire simple de la ligne de suivi. Pour une facture CAAR issue d'une production, l'éditeur donne aussi la main sur le TCD.
 * Null pour une facture saisie à la main, pour un avoir, ou si le droit « Rectifier une facture établie » manque
 * (l'écran de modification simple reste alors utilisé).
 */
export async function findIssuedForInvoice(actor: AuthUser, invoiceId: string): Promise<string | null> {
  if (!can(actor, "A_RECT", "EDIT") || !can(actor, "FACT", "EDIT")) return null;
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId }, select: { legacyId: true } });
  if (!invoice?.legacyId) return null;
  const doc = await db.issuedInvoice.findFirst({ where: { invoiceLegacyId: invoice.legacyId }, select: { id: true, payload: true } });
  if (!doc) return null;
  return str(obj(doc.payload).kind) === "avoir" ? null : doc.id;
}
