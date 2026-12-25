import { db } from "@/lib/db";
import { jsonList } from "@/lib/json-list";
import { readWorkbook, writeWorkbook } from "@/lib/spreadsheet";
import type { Prisma, ProviderRib, TransferBatch } from "@/generated/prisma/client";
import { can, requireAccess, requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { logAction } from "@/features/journal/services/journal-service";
import type { CorrectBatchLineInput, DecideBatchInput, DecideLineChangeInput, ProposeLineChangeInput, SheetInput, UploadCheckOptions } from "@/features/transfers/schemas";
import {
  BANKS,
  DONOR,
  TRANSFER_PRODUCTS,
  accountKey,
  ribKey,
  ribParts,
  ribValid,
  splitAmount,
  splitName,
  type TransferProduct,
} from "@/features/transfers/services/rib";
import { alignStatementTitles } from "@/features/statement/services/title-service";
import { getControlSettings } from "@/features/settings/services/settings-service";
import { analyseTransfer, batchSignature, detectTransferSheet, extractTransferLines, type KnownAccount, type TransferKnowledge } from "@/features/transfers/services/transfer-check";
import { batchProductLabel, onlyRefunds, REFUND_FILE, type RefundRequestLite } from "@/features/transfers/lib/batch-product";
import { loadRefundRequests } from "@/features/transfers/services/batch-product";
import { productLabel, readTransferLines, storeTransferLine, type TransferLine } from "@/features/transfers/services/transfer-lines";
import { applyLineChange, type BatchChange } from "@/features/transfers/lib/line-change";
import type { BlockedRibLine, ProviderChoice, SheetLine, SheetRequest, TransferAnalysis, TransferBatchDTO } from "@/features/transfers/types";
import { fail, ok, type ActionResult } from "@/types";
import { round2 } from "@/utils/amounts";
import { MONTHS_FR, shiftIsoDate, toIsoDate, todayIso } from "@/utils/dates";
import { formatDA } from "@/utils/format";
import { nameSimilarity, nameTokens, upperPlain } from "@/utils/text";

/** Fichier envoyé par le navigateur. */
export interface TransferFile {
  name: string;
  bytes: Uint8Array;
}

function obj(value: Prisma.JsonValue): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function ribList(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap((item) => (item && typeof item === "object" && "rib" in item ? [String((item as { rib: unknown }).rib)] : [])) : [];
}

/** Base de connaissance : référentiel RIB et envois non rejetés (historique des virements validés). */
async function loadKnowledge(): Promise<TransferKnowledge & { ribs: ProviderRib[] }> {
  const [ribs, batches, settings] = await Promise.all([db.providerRib.findMany(), db.transferBatch.findMany({ where: { status: { not: "rejete" } } }), getControlSettings()]);
  const accounts = new Map<string, KnownAccount>();
  for (const rib of ribs) {
    const extra = obj(rib.extra);
    accounts.set(rib.key, {
      key: rib.key,
      noms: jsonList(rib.noms),
      types: jsonList(rib.types),
      rib: rib.rib,
      oldRibs: ribList(extra.anciens),
      refusedRibs: ribList(extra.refuses),
      status: rib.status,
      history: [],
    });
  }
  const known = batches.map((batch) => {
    const lines = readTransferLines(batch.lines);
    if (batch.status === "valide") {
      for (const line of lines) {
        if (line.sens !== "C") continue;
        const account = accounts.get(`${line.banque}${line.compte}`);
        if (account) account.history.push({ batchId: batch.id, ref: batch.ref, mois: batch.mois, amount: line.montant });
      }
    }
    return { id: batch.id, ref: batch.ref, mois: batch.mois, src: String(obj(batch.extra).src ?? ""), status: batch.status, signature: batchSignature(lines) };
  });
  const byName = new Map<string, Set<string>>();
  for (const account of accounts.values()) {
    if (account.status === "supprime") continue;
    for (const name of account.noms) {
      const key = nameTokens(name).sort().join(" ");
      if (!key) continue;
      byName.set(key, new Set([...(byName.get(key) ?? []), account.key]));
    }
  }
  return { accounts, batches: known, byName, ribs, monthlyThreshold: settings.seuil };
}

function toBatchDTO(batch: TransferBatch, statement: TransferBatchDTO["statement"], refunds: readonly RefundRequestLite[] = []): TransferBatchDTO {
  const extra = obj(batch.extra);
  return {
    id: batch.id,
    ref: batch.ref,
    fichier: batch.fichier,
    type: batch.type,
    produit: batchProductLabel(batch.type, batch.lines, refunds, productLabel(batch.type)),
    annee: batch.annee,
    mois: batch.mois,
    debit: decimalToNumber(batch.debit),
    credit: decimalToNumber(batch.credit),
    nb: batch.nb,
    status: batch.status,
    verdict: batch.verdict,
    src: String(extra.src ?? ""),
    comment: String(extra.comment ?? ""),
    updatedAt: batch.updatedAt.toISOString(),
    statement,
  };
}

/** Historique des envois de virements d'une année (avec le débit du relevé correspondant). */
export async function listBatches(actor: AuthUser, year: number | null): Promise<ActionResult<{ batches: TransferBatchDTO[]; years: number[]; canEdit: boolean }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  try {
    const all = await db.transferBatch.findMany({ orderBy: [{ annee: "desc" }, { updatedAt: "desc" }] });
    const years = [...new Set(all.map((batch) => batch.annee).filter((value): value is number => value !== null))].sort((a, b) => b - a);
    const selected = year ? all.filter((batch) => batch.annee === year) : all;
    const debits = selected.map((batch) => batch.debit).filter((debit) => decimalToNumber(debit) > 0);
    const lines = debits.length && can(actor, "RELEVE") ? await db.bankStatementLine.findMany({ where: { sens: "DEBIT", montant: { in: debits } }, select: { montant: true, date: true, status: true } }) : [];
    const refunds = await loadRefundRequests();
    return ok({
      batches: selected.map((batch) => {
        const match = lines.find((line) => Math.abs(decimalToNumber(line.montant) - decimalToNumber(batch.debit)) < 0.01);
        return toBatchDTO(batch, match ? { date: toIsoDate(match.date) ?? "", status: match.status } : null, refunds);
      }),
      years,
      canEdit: can(actor, "VIR", "EDIT"),
    });
  } catch (error) {
    console.error("[virements] historique :", error);
    return fail("L'historique des virements n'a pas pu être chargé.", "DATABASE");
  }
}

/** Demandes de modification de lignes enregistrées dans un envoi (lecture tolérante). */
export function readBatchChanges(extra: Prisma.JsonValue): BatchChange[] {
  const raw = obj(extra).changes;
  if (!Array.isArray(raw)) return [];
  const out: BatchChange[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const e = item as Record<string, unknown>;
    const op = e.op === "ajouter" || e.op === "retirer" ? e.op : null;
    if (!op || !e.id) continue;
    const text = (key: string): string => (e[key] === undefined || e[key] === null ? "" : String(e[key]));
    out.push({
      id: text("id"),
      op,
      statut: e.statut === "valide" || e.statut === "refuse" ? e.statut : "attente",
      row: Number(e.row) || 0,
      nom: text("nom"),
      prenom: text("prenom"),
      adresse: text("adresse"),
      rib: text("rib"),
      montant: Number(e.montant) || 0,
      motif: text("motif"),
      parNom: text("parNom"),
      le: text("le"),
      decideParNom: text("decideParNom"),
      decideLe: text("decideLe"),
      motifRefus: text("motifRefus"),
    });
  }
  return out;
}

/** Détail d'un envoi avec son contrôle complet. */
export async function getBatch(
  actor: AuthUser,
  id: string,
): Promise<ActionResult<{ batch: TransferBatchDTO; analysis: TransferAnalysis; canEdit: boolean; isAdmin: boolean; changes: BatchChange[]; providers: ProviderChoice[] }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  const batch = await db.transferBatch.findUnique({ where: { id } });
  if (!batch) return fail("Envoi introuvable.", "NOT_FOUND");
  const knowledge = await loadKnowledge();
  const analysis = analyseTransfer(readTransferLines(batch.lines), knowledge, {
    type: batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "auto",
    mois: batch.mois,
    fileName: batch.fichier,
    selfId: batch.id,
  });
  const canEdit = can(actor, "VIR", "EDIT");
  const providers: ProviderChoice[] =
    canEdit && batch.status !== "valide"
      ? knowledge.ribs
          .filter((rib) => rib.status !== "supprime" && rib.rib && ribValid(rib.rib))
          .map((rib) => ({ id: rib.id, rib: rib.rib, label: `${jsonList(rib.noms)[0] ?? ""}${rib.wilaya ? ` (${rib.wilaya})` : ""}` }))
          .sort((a, b) => a.label.localeCompare(b.label, "fr"))
      : [];
  return ok({ batch: toBatchDTO(batch, null, await loadRefundRequests()), analysis, canEdit, isAdmin: actor.isAdmin, changes: readBatchChanges(batch.extra), providers });
}

/**
 * Contrôle un fichier de virements déposé : il est lu, analysé et enregistré « en attente »
 * (ou met à jour l'envoi existant du même nom), prêt à être validé ou rejeté.
 */
export async function checkUploadedFile(actor: AuthUser, file: TransferFile, options: UploadCheckOptions): Promise<ActionResult<{ id: string }>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  let sheets;
  try {
    sheets = readWorkbook(file.bytes);
  } catch (error) {
    console.error("[virements] lecture :", error);
    return fail(`Le fichier « ${file.name} » n'a pas pu être lu.`, "VALIDATION");
  }
  const sheet = sheets.map((entry) => ({ entry, detected: detectTransferSheet(entry.rows) })).find((item) => item.detected !== null);
  if (!sheet?.detected) return fail(`Aucun onglet de « ${file.name} » ne contient les colonnes BANQUE / AGENCE / COMPTE / MONTANT / SENS.`, "VALIDATION");
  const lines = extractTransferLines(sheet.entry.rows, sheet.detected);
  const existing = await db.transferBatch.findFirst({ where: { fichier: file.name } });
  const knowledge = await loadKnowledge();
  const analysis = analyseTransfer(lines, knowledge, { type: options.type, mois: options.mois, fileName: file.name, selfId: existing?.id ?? null });
  const ref = file.name.replace(/\.(xlsx|xls|xlsm|csv)$/i, "");
  const data = {
    ref: existing?.ref ?? ref,
    fichier: file.name,
    type: analysis.type,
    annee: options.annee,
    mois: options.mois,
    debit: analysis.debit ?? 0,
    credit: analysis.credit,
    nb: analysis.credits,
    status: existing?.status === "valide" ? "valide" : "attente",
    verdict: analysis.verdict,
    lines: lines.map(storeTransferLine) as Prisma.InputJsonValue,
  };
  const saved = existing
    ? await db.transferBatch.update({ where: { id: existing.id }, data: { ...data, extra: { ...obj(existing.extra), src: "crm", maj: actor.name } as Prisma.InputJsonObject } })
    : await db.transferBatch.create({ data: { ...data, legacyId: `env-${crypto.randomUUID()}`, extra: { src: "crm", cree: actor.name } } });
  await logAction(actor, "Contrôle virement prestataires", `${file.name} – ${analysis.credits} virement(s) – ${formatDA(analysis.credit)}`);
  await alignStatementTitles(actor);
  return ok({ id: saved.id });
}

/** Met à jour le référentiel RIB à la validation d'un envoi : nouveaux prestataires ajoutés, changements de RIB signalés. */
async function updateReferential(actor: AuthUser, batch: TransferBatch, analysis: TransferAnalysis): Promise<{ added: number; changes: number }> {
  const corrections = Array.isArray(obj(batch.extra).corrections) ? (obj(batch.extra).corrections as unknown[]).map((item) => obj(item as Prisma.JsonValue)) : [];
  const motifFor = (full: string): string => String(corrections.find((item) => String(item.nouveau ?? "") === full)?.motif ?? "");
  let added = 0;
  let changes = 0;
  const seen = new Set<string>();
  for (const line of analysis.lines) {
    if (line.sens !== "C" || !line.ribOk) continue;
    const key = `${line.banque}${line.compte}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const full = `${line.banque}${line.agence}${line.compte}${line.cle.padStart(2, "0")}`;
    const name = `${line.nom} ${line.prenom}`.replace(/\s+/g, " ").trim().toUpperCase();
    const existing = await db.providerRib.findFirst({ where: { key } });
    if (existing) {
      const extra = obj(existing.extra);
      const existingNoms = jsonList(existing.noms);
      const existingTypes = jsonList(existing.types);
      const noms = name && !existingNoms.includes(name) ? [...existingNoms, name] : existingNoms;
      const types = analysis.type && !existingTypes.includes(analysis.type) ? [...existingTypes, analysis.type] : existingTypes;
      let status = existing.status;
      const proposed = obj((extra.propose ?? null) as Prisma.JsonValue);
      if (line.kind === "rib" && existing.rib !== full && proposed.rib !== full) {
        extra.propose = { rib: full, envoi: batch.ref, mois: `${batch.mois} ${batch.annee ?? ""}`.trim(), le: new Date().toISOString(), nom: name, par: actor.id, parNom: actor.name, motif: motifFor(full) };
        status = "a_valider";
        changes += 1;
      }
      await db.providerRib.update({ where: { id: existing.id }, data: { noms, types, status, rib: existing.rib || full, extra: extra as Prisma.InputJsonObject } });
    } else {
      const change = line.kind === "compte";
      await db.providerRib.create({
        data: {
          legacyId: `r${key}`,
          key,
          rib: full,
          noms: name ? [name] : [],
          types: [analysis.type],
          wilaya: line.adresse.toUpperCase(),
          status: change ? "a_valider" : "actif",
          origine: `envoi ${batch.ref} (${batch.mois} ${batch.annee ?? ""})`.trim(),
          extra: change ? { nouveau: true, change: { type: "compte", autres: line.otherAccounts, envoi: batch.ref, par: actor.id, parNom: actor.name } } : { nouveau: true },
        },
      });
      if (change) changes += 1;
      else added += 1;
    }
  }
  return { added, changes };
}

/** Libère les demandes de paiement marquées « déjà envoyées » dans un état de virements rejeté : elles redeviennent sélectionnables. */
async function releaseRequests(name: string): Promise<void> {
  if (!name) return;
  const rows = await db.paymentRequest.findMany({ where: { extra: { path: ["virEnvoi", "ref"], equals: name } }, select: { id: true, extra: true } });
  for (const row of rows) {
    const { virEnvoi: _removed, ...rest } = obj(row.extra) as Record<string, Prisma.JsonValue>;
    await db.paymentRequest.update({ where: { id: row.id }, data: { extra: rest as Prisma.InputJsonObject } });
  }
}

/**
 * Lignes de virement dont le RIB est incorrect ou bloquant, dans les envois en attente : elles sont signalées dès l'entrée
 * dans « Virements et RIB », sans avoir à ouvrir chaque envoi.
 */
export async function listBlockedRibs(actor: AuthUser): Promise<ActionResult<{ items: BlockedRibLine[]; canEdit: boolean }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  const canEdit = can(actor, "VIR", "EDIT");
  const batches = await db.transferBatch.findMany({ where: { status: "attente" }, orderBy: { updatedAt: "desc" } });
  if (batches.length === 0) return ok({ items: [], canEdit });
  const knowledge = await loadKnowledge();
  const items: BlockedRibLine[] = [];
  for (const batch of batches) {
    const analysis = analyseTransfer(readTransferLines(batch.lines), knowledge, {
      type: batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "auto",
      mois: batch.mois,
      fileName: batch.fichier,
      selfId: batch.id,
    });
    for (const line of analysis.lines) {
      if (line.sens !== "C" || line.severity !== "err") continue;
      items.push({
        batchId: batch.id,
        ref: batch.ref,
        fichier: batch.fichier,
        mois: batch.mois,
        annee: batch.annee,
        row: line.row,
        nom: line.nom,
        prenom: line.prenom,
        adresse: line.adresse,
        rib: `${line.banque}${line.agence}${line.compte}${line.cle.padStart(2, "0")}`,
        montant: line.montant,
        issues: line.issues.filter((issue) => issue.severity === "err").map((issue) => issue.message),
      });
    }
  }
  return ok({ items, canEdit });
}

/**
 * Inscrit un RIB corrigé dans le référentiel des prestataires pour qu'il ne soit plus à re-saisir : un administrateur l'enregistre
 * tout de suite ; pour les autres profils il apparaît dans « Référentiel RIB » à valider, avec le motif.
 */
async function registerCorrectedRib(
  actor: AuthUser,
  batch: TransferBatch,
  corrected: { key: string; rib: string; name: string; address: string; motif: string },
): Promise<string> {
  const now = new Date().toISOString();
  const existing = await db.providerRib.findFirst({ where: { key: corrected.key } });
  const type = batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "A";
  if (!existing) {
    await db.providerRib.create({
      data: {
        legacyId: `r${corrected.key}`,
        key: corrected.key,
        rib: corrected.rib,
        noms: corrected.name ? [corrected.name] : [],
        types: [type],
        wilaya: corrected.address.toUpperCase(),
        status: actor.isAdmin ? "actif" : "a_valider",
        origine: `correction envoi ${batch.ref} (${batch.mois} ${batch.annee ?? ""})`.trim(),
        extra: actor.isAdmin ? { valide: { le: now, par: actor.id, nom: actor.name, action: "correction de RIB", motif: corrected.motif } } : { nouveau: true, change: { type: "correction", autres: [], envoi: batch.ref, par: actor.id, parNom: actor.name, motif: corrected.motif } },
      },
    });
    return actor.isAdmin ? "ajouté" : "ajouté, à valider";
  }
  if (existing.rib === corrected.rib) return "déjà à jour";
  const extra = obj(existing.extra);
  const existingNoms = jsonList(existing.noms);
  const existingTypes = jsonList(existing.types);
  const noms = corrected.name && !existingNoms.includes(corrected.name) ? [...existingNoms, corrected.name] : existingNoms;
  const types = existingTypes.includes(type) ? existingTypes : [...existingTypes, type];
  if (actor.isAdmin) {
    const anciens = Array.isArray(extra.anciens) ? extra.anciens : [];
    const { propose: _removed, ...rest } = extra;
    await db.providerRib.update({
      where: { id: existing.id },
      data: { rib: corrected.rib, noms, types, status: "actif", extra: { ...rest, anciens: [...anciens, { rib: existing.rib, jusquau: now, motif: corrected.motif, demandePar: actor.name }], valide: { le: now, par: actor.id, nom: actor.name, action: "correction de RIB", motif: corrected.motif } } as Prisma.InputJsonObject },
    });
    return "remplacé";
  }
  await db.providerRib.update({
    where: { id: existing.id },
    data: { noms, types, status: "a_valider", extra: { ...extra, propose: { rib: corrected.rib, envoi: batch.ref, mois: `${batch.mois} ${batch.annee ?? ""}`.trim(), le: now, nom: corrected.name, par: actor.id, parNom: actor.name, motif: corrected.motif } } as Prisma.InputJsonObject },
  });
  return "changement à valider";
}

/**
 * Corrige le RIB d'une ligne de virement (C) d'un envoi qui n'est pas encore validé : le nouveau RIB doit avoir 20 chiffres,
 * une clé exacte et, pour un compte CCP, l'agence 99999. Le motif est obligatoire ; il est gardé dans l'envoi, écrit au journal
 * et transmis au référentiel RIB, où l'administrateur valide le changement.
 */
export async function correctBatchLine(actor: AuthUser, input: CorrectBatchLineInput): Promise<ActionResult<{ verdict: string }>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  const batch = await db.transferBatch.findUnique({ where: { id: input.id } });
  if (!batch) return fail("Envoi introuvable.", "NOT_FOUND");
  if (batch.status === "valide") return fail("Cet envoi est déjà validé : remettez-le en attente avant de corriger un RIB.", "CONFLICT");
  const parts = ribParts(input.rib);
  if (!parts) return fail("Le RIB doit avoir 20 chiffres.", "VALIDATION");
  if (!BANKS[parts.banque]) return fail(`Code banque ${parts.banque} inconnu.`, "VALIDATION");
  if (parts.banque === "007" && parts.agence !== "99999") return fail("Un compte CCP a l'agence 99999.", "VALIDATION");
  const expected = String(ribKey(parts.agence, parts.compte)).padStart(2, "0");
  if (parts.cle !== expected) return fail(`Clé RIB erronée : ${parts.cle} au lieu de ${expected}.`, "VALIDATION");
  const lines = readTransferLines(batch.lines);
  const index = lines.findIndex((line) => line.row === input.row && line.sens === "C");
  const line = lines[index];
  if (!line) return fail("Ligne de virement introuvable dans cet envoi.", "NOT_FOUND");
  const before = `${line.banque}${line.agence}${line.compte}${line.cle.padStart(2, "0")}`;
  const after = `${parts.banque}${parts.agence}${parts.compte}${parts.cle}`;
  if (before === after) return fail("Ce RIB est déjà celui de la ligne.", "VALIDATION");
  const next = lines.map((item, position) => (position === index ? { ...item, banque: parts.banque, agence: parts.agence, compte: parts.compte, cle: parts.cle } : item));
  const knowledge = await loadKnowledge();
  const analysis = analyseTransfer(next, knowledge, {
    type: batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "auto",
    mois: batch.mois,
    fileName: batch.fichier,
    selfId: batch.id,
  });
  const name = `${line.nom} ${line.prenom}`.replace(/\s+/g, " ").trim();
  const extra = obj(batch.extra);
  const corrections = Array.isArray(extra.corrections) ? extra.corrections : [];
  await db.transferBatch.update({
    where: { id: batch.id },
    data: {
      lines: next.map(storeTransferLine) as Prisma.InputJsonValue,
      verdict: analysis.verdict,
      extra: { ...extra, corrections: [...corrections, { row: line.row, nom: name, ancien: before, nouveau: after, motif: input.motif, par: actor.id, parNom: actor.name, le: new Date().toISOString() }] } as Prisma.InputJsonObject,
    },
  });
  const referential = await registerCorrectedRib(actor, batch, { key: `${parts.banque}${parts.compte}`, rib: after, name: name.toUpperCase(), address: line.adresse, motif: input.motif });
  await logAction(actor, "RIB d'une ligne de virement corrigé", `${batch.ref} – ligne ${line.row} – ${name} : ${before} → ${after} – motif : ${input.motif} – référentiel : ${referential}`);
  return ok({ verdict: analysis.verdict });
}

/**
 * Applique une demande d'ajout ou de retrait sur un envoi non validé : lignes, ligne débitrice, total et nombre de virements
 * sont recalculés, le contrôle est refait et la demande est marquée « validée » dans l'envoi. Pour un retrait, les demandes de paiement
 * du prestataire sont libérées quand elles peuvent être identifiées sans doute.
 */
async function applyChange(actor: AuthUser, batch: TransferBatch, change: BatchChange): Promise<ActionResult<{ released: number }>> {
  if (batch.status === "valide") return fail("Cet envoi est déjà validé : remettez-le en attente avant de modifier ses lignes.", "CONFLICT");
  const result = applyLineChange(readTransferLines(batch.lines), change);
  if (!result.ok) return fail(result.error, "CONFLICT");
  const knowledge = await loadKnowledge();
  const analysis = analyseTransfer(result.lines, knowledge, {
    type: batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "auto",
    mois: batch.mois,
    fileName: batch.fichier,
    selfId: batch.id,
  });
  const extra = obj(batch.extra);
  const now = new Date().toISOString();
  const changes = readBatchChanges(batch.extra).filter((entry) => entry.id !== change.id);
  const decided: BatchChange = { ...change, statut: "valide", decideParNom: actor.name, decideLe: now };
  let released = 0;
  if (change.op === "retirer" && !extra.partie && Array.isArray(extra.demandes) && extra.demandes.length) {
    const target = `${change.nom} ${change.prenom}`.replace(/\s+/g, " ").trim();
    const requests = await db.paymentRequest.findMany({ where: { id: { in: extra.demandes.map(String) } }, select: { id: true, beneficiaire: true, extra: true } });
    for (const request of requests) {
      const sent = obj(request.extra).virEnvoi;
      if (!sent || !String(obj(sent as Prisma.JsonValue).ref ?? "").includes(batch.ref)) continue;
      if (nameSimilarity(request.beneficiaire, target) < 0.99 || nameSimilarity(target, request.beneficiaire) < 0.99) continue;
      const { virEnvoi: _removed, ...rest } = obj(request.extra) as Record<string, Prisma.JsonValue>;
      await db.paymentRequest.update({ where: { id: request.id }, data: { extra: rest as Prisma.InputJsonObject } });
      released++;
    }
  }
  await db.transferBatch.update({
    where: { id: batch.id },
    data: {
      lines: result.lines.map(storeTransferLine) as Prisma.InputJsonValue,
      debit: result.credit,
      credit: result.credit,
      nb: result.nb,
      verdict: analysis.verdict,
      extra: { ...extra, changes: [...changes, decided] } as unknown as Prisma.InputJsonObject,
    },
  });
  const who = `${change.nom} ${change.prenom}`.trim();
  await logAction(
    actor,
    change.op === "ajouter" ? "Ligne ajoutée à un envoi de virements" : "Ligne retirée d'un envoi de virements",
    `${batch.ref} – ${who} – ${formatDA(change.montant)} – motif : ${change.motif} – demandé par ${change.parNom || actor.name} – nouveau total ${formatDA(result.credit)} (${result.nb} virements)${released ? ` – ${released} demande(s) de paiement libérée(s)` : ""}`,
  );
  return ok({ released });
}

/**
 * Demande l'ajout (prestataire du référentiel + montant) ou le retrait d'une ligne dans un envoi déjà établi, avec un motif obligatoire.
 * La demande d'un non-administrateur reste « en attente » : l'envoi ne change qu'après la décision d'un administrateur.
 * Celle d'un administrateur s'applique tout de suite.
 */
export async function proposeLineChange(actor: AuthUser, input: ProposeLineChangeInput): Promise<ActionResult<{ applied: boolean; released: number }>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  const batch = await db.transferBatch.findUnique({ where: { id: input.id } });
  if (!batch) return fail("Envoi introuvable.", "NOT_FOUND");
  if (batch.status === "valide") return fail("Cet envoi est déjà validé : remettez-le en attente avant de modifier ses lignes.", "CONFLICT");
  if (batch.status === "rejete") return fail("Cet envoi est rejeté : il ne peut plus être modifié.", "CONFLICT");
  const lines = readTransferLines(batch.lines);
  const existing = readBatchChanges(batch.extra);
  const now = new Date().toISOString();
  const base = { id: crypto.randomUUID(), statut: "attente" as const, motif: input.motif, parNom: actor.name, le: now, decideParNom: "", decideLe: "", motifRefus: "" };
  let change: BatchChange;
  if (input.op === "retirer") {
    const line = lines.find((item) => item.sens === "C" && item.row === input.row);
    if (!line) return fail("Ligne de virement introuvable dans cet envoi.", "NOT_FOUND");
    if (existing.some((entry) => entry.statut === "attente" && entry.op === "retirer" && entry.row === line.row)) return fail("Un retrait est déjà demandé pour cette ligne.", "CONFLICT");
    change = { ...base, op: "retirer", row: line.row, nom: line.nom, prenom: line.prenom, adresse: line.adresse, rib: `${line.banque}${line.agence}${line.compte}${line.cle.padStart(2, "0")}`, montant: line.montant };
  } else {
    const account = await db.providerRib.findUnique({ where: { id: input.ribId } });
    if (!account || account.status === "supprime") return fail("Prestataire introuvable dans le référentiel.", "NOT_FOUND");
    if (!ribValid(account.rib)) return fail("Le RIB de ce prestataire est incomplet ou sa clé est fausse : corrigez-le dans le référentiel avant de l'ajouter.", "VALIDATION");
    const history = await db.transferBatch.findMany({ select: { lines: true } });
    const names = namesFromHistory(account.key, history) ?? splitName(jsonList(account.noms)[0] ?? "");
    if (!names.nom) return fail("Ce prestataire n'a pas de nom dans le référentiel.", "VALIDATION");
    if (existing.some((entry) => entry.statut === "attente" && entry.op === "ajouter" && entry.rib === account.rib)) return fail("Un ajout est déjà demandé pour ce prestataire.", "CONFLICT");
    change = { ...base, op: "ajouter", row: 0, nom: names.nom, prenom: names.prenom, adresse: account.wilaya.slice(0, 80), rib: account.rib, montant: round2(input.montant) };
    // Vérifie tout de suite que la ligne peut être ajoutée (pas de doublon de compte).
    const check = applyLineChange(lines, change);
    if (!check.ok) return fail(check.error, "CONFLICT");
  }
  if (actor.isAdmin) {
    const applied = await applyChange(actor, batch, change);
    return applied.success ? ok({ applied: true, released: applied.data.released }) : applied;
  }
  await db.transferBatch.update({ where: { id: batch.id }, data: { extra: { ...obj(batch.extra), changes: [...existing, change] } as unknown as Prisma.InputJsonObject } });
  await logAction(actor, input.op === "ajouter" ? "Ajout d'une ligne demandé" : "Retrait d'une ligne demandé", `${batch.ref} – ${change.nom} ${change.prenom} – ${formatDA(change.montant)} – motif : ${input.motif} – en attente de validation d'un administrateur`);
  return ok({ applied: false, released: 0 });
}

/** Décision d'un administrateur sur une demande de modification d'un envoi : validée (appliquée) ou refusée. */
export async function decideLineChange(actor: AuthUser, input: DecideLineChangeInput): Promise<ActionResult<{ applied: boolean; released: number }>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  const batch = await db.transferBatch.findUnique({ where: { id: input.id } });
  if (!batch) return fail("Envoi introuvable.", "NOT_FOUND");
  const changes = readBatchChanges(batch.extra);
  const change = changes.find((entry) => entry.id === input.changeId);
  if (!change) return fail("Demande introuvable.", "NOT_FOUND");
  if (change.statut !== "attente") return fail("Cette demande a déjà été traitée.", "CONFLICT");
  if (input.decision === "valider") {
    const applied = await applyChange(actor, batch, change);
    return applied.success ? ok({ applied: true, released: applied.data.released }) : applied;
  }
  const refused: BatchChange = { ...change, statut: "refuse", decideParNom: actor.name, decideLe: new Date().toISOString(), motifRefus: input.motif ?? "" };
  await db.transferBatch.update({
    where: { id: batch.id },
    data: { extra: { ...obj(batch.extra), changes: [...changes.filter((entry) => entry.id !== change.id), refused] } as unknown as Prisma.InputJsonObject },
  });
  await logAction(actor, "Modification d'un envoi refusée", `${batch.ref} – ${change.op === "ajouter" ? "ajout" : "retrait"} de ${change.nom} ${change.prenom} (${formatDA(change.montant)})${input.motif ? ` – motif du refus : ${input.motif}` : ""}`);
  return ok({ applied: false, released: 0 });
}

/** Envois qui ont des demandes d'ajout ou de retrait de ligne en attente de la décision d'un administrateur. */
export async function listPendingChanges(actor: AuthUser): Promise<ActionResult<Array<{ id: string; ref: string; count: number }>>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  const batches = await db.transferBatch.findMany({ where: { status: { not: "rejete" } }, select: { id: true, ref: true, fichier: true, extra: true } });
  const items = batches
    .map((batch) => ({ id: batch.id, ref: batch.ref || batch.fichier, count: readBatchChanges(batch.extra).filter((change) => change.statut === "attente").length }))
    .filter((item) => item.count > 0);
  return ok(items);
}

/** Valide, rejette ou met en attente un envoi. Un envoi bloquant ne peut pas être validé. */
export async function decideBatch(actor: AuthUser, input: DecideBatchInput): Promise<ActionResult<{ added: number; changes: number }>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  const batch = await db.transferBatch.findUnique({ where: { id: input.id } });
  if (!batch) return fail("Envoi introuvable.", "NOT_FOUND");
  if (input.statut === "rejete" && input.comment.trim().length < 3) return fail("Indiquez le motif du rejet : il reste dans l'historique de l'envoi.", "VALIDATION");
  const knowledge = await loadKnowledge();
  const analysis = analyseTransfer(readTransferLines(batch.lines), knowledge, {
    type: batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "auto",
    mois: batch.mois,
    fileName: batch.fichier,
    selfId: batch.id,
  });
  if (input.statut === "valide" && analysis.verdict === "err") return fail("Corrigez les lignes bloquantes avant de valider.", "VALIDATION");
  if (input.statut === "valide" && analysis.overMonthly && !actor.isAdmin) {
    return fail("Un prestataire dépasse le seuil mensuel de double validation : seul un administrateur peut valider cet envoi.", "FORBIDDEN");
  }
  let result = { added: 0, changes: 0 };
  if (input.statut === "valide") result = await updateReferential(actor, batch, analysis);
  if (input.statut === "rejete") await releaseRequests(batch.ref || batch.fichier);
  await db.transferBatch.update({
    where: { id: batch.id },
    data: { status: input.statut, verdict: analysis.verdict, extra: {
        ...obj(batch.extra),
        comment: input.comment,
        maj: actor.name,
        ...(input.statut === "rejete" ? { rejet: { motif: input.comment.trim(), par: actor.name, le: new Date().toISOString() } } : {}),
      } as Prisma.InputJsonObject,
    },
  });
  await logAction(
    actor,
    `Envoi virements prestataires ${input.statut === "valide" ? "validé" : input.statut === "rejete" ? "rejeté" : "en attente"}`,
    `${batch.ref} – ${formatDA(decimalToNumber(batch.credit))} – ${batch.nb} virements${result.added ? ` – ${result.added} nouveau(x) RIB` : ""}${result.changes ? ` – ${result.changes} changement(s) de RIB` : ""}${input.statut === "rejete" ? ` – motif : ${input.comment.trim()}` : ""}`,
  );
  return ok(result);
}

/**
 * Supprime définitivement des envois **rejetés** (jamais un envoi validé ou en attente), par exemple quand l'envoi a été refait.
 * Une ligne du relevé qui portait le titre d'un envoi supprimé retrouve le libellé de la banque. L'opération est écrite dans le journal.
 */
export async function deleteRejectedBatches(actor: AuthUser, input: { ids: string[] }): Promise<ActionResult<{ deleted: number }>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  try {
    const batches = await db.transferBatch.findMany({ where: { id: { in: input.ids } } });
    if (batches.length === 0) return fail("Envoi introuvable.", "NOT_FOUND");
    const notRejected = batches.filter((batch) => batch.status !== "rejete");
    if (notRejected.length > 0) return fail(`Seuls les envois rejetés peuvent être supprimés (« ${notRejected[0]?.ref || notRejected[0]?.fichier} » ne l'est pas).`, "CONFLICT");
    // Tout ou rien : les lignes du relevé retrouvent leur libellé et les envois disparaissent dans la même transaction.
    await db.$transaction(
      async (tx) => {
        for (const batch of batches) {
          const titled = await tx.bankStatementLine.findMany({ where: { extra: { path: ["rapprocheEnvoi"], equals: batch.id } } });
          for (const line of titled) {
            const { libelleBanque, rapprocheEnvoi: _removed, rapprochePar: _by, ...rest } = obj(line.extra);
            void _removed;
            void _by;
            await tx.bankStatementLine.update({
              where: { id: line.id },
              data: { libelle: typeof libelleBanque === "string" && libelleBanque ? libelleBanque : line.libelle, extra: rest as Prisma.InputJsonObject },
            });
          }
        }
        await tx.transferBatch.deleteMany({ where: { id: { in: batches.map((batch) => batch.id) }, status: "rejete" } });
      },
      { timeout: 30000, maxWait: 10000 },
    );
    await logAction(
      actor,
      "Envois de virements rejetés supprimés",
      batches.map((batch) => `${batch.ref || batch.fichier} (${formatDA(decimalToNumber(batch.debit))}, ${batch.nb} virements)`).join(" ; "),
    );
    return ok({ deleted: batches.length });
  } catch (error) {
    console.error("[virements] suppression des rejets :", error);
    return fail("La suppression n'a pas pu être faite.", "DATABASE");
  }
}

/** Fichier Excel au format de la banque (ligne D puis lignes C). */
export async function batchWorkbook(actor: AuthUser, id: string): Promise<ActionResult<{ name: string; bytes: Uint8Array }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  const batch = await db.transferBatch.findUnique({ where: { id } });
  if (!batch) return fail("Envoi introuvable.", "NOT_FOUND");
  const lines = readTransferLines(batch.lines);
  const rows: Array<Array<string | number | null>> = [["BANQUE", "AGENCE", "COMPTE", "Clé", "NOM", "PRENOM", "ADRESSE", "MONTANT", "SENS"]];
  for (const line of lines) rows.push([line.banque, line.agence, line.compte, line.cle, line.nom, line.prenom, line.adresse, line.montant, line.sens]);
  const name = /\.xlsx$/i.test(batch.fichier) ? batch.fichier : `${batch.ref || "virements"}.xlsx`;
  return ok({ name, bytes: writeWorkbook([{ name: "Feuil1", rows, widths: [9, 9, 16, 5, 24, 26, 24, 14, 6] }]) });
}

/* ------------------------------------------------------------------ état des virements */

function productOfRequest(produit: string): TransferProduct | null {
  if (produit === TRANSFER_PRODUCTS.B.dpProduct) return "B";
  if (produit === TRANSFER_PRODUCTS.A.dpProduct) return "A";
  if (produit === TRANSFER_PRODUCTS.C.dpProduct || produit === "Tiers payant") return "C";
  return null;
}

function sentRef(extra: Prisma.JsonValue): string | null {
  const value = obj(extra).virEnvoi;
  if (!value) return null;
  if (typeof value === "string") return value;
  const ref = obj(value as Prisma.JsonValue).ref;
  return typeof ref === "string" ? ref : "déjà envoyée";
}

/**
 * Demandes de paiement proposées pour l'état des virements : par virement, produit assistance routière ou BDG.
 * Avec `ids`, la fiche est limitée à ces demandes (par exemple celles qui viennent d'être importées).
 */
export async function sheetRequests(actor: AuthUser, ids: string[] | null): Promise<ActionResult<{ requests: SheetRequest[]; others: number }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  const rows = await db.paymentRequest.findMany({ where: ids ? { id: { in: ids } } : { archived: false }, orderBy: { num: "desc" } });
  const limit = shiftIsoDate(todayIso(), -30);
  const batches = await db.transferBatch.findMany({ where: { status: { not: "rejete" } }, select: { ref: true, fichier: true, lines: true, updatedAt: true } });
  const ribs = (await db.providerRib.findMany({ where: { status: { not: "supprime" }, rib: { not: "" } }, select: { noms: true } })).map((rib) => ({ noms: jsonList(rib.noms) }));
  const requests: SheetRequest[] = [];
  let others = 0;
  for (const row of rows) {
    const product = productOfRequest(row.produit);
    if (!product || row.mode === "CHEQUE" || decimalToNumber(row.montant) <= 0) {
      if (ids) others += 1;
      continue;
    }
    const date = toIsoDate(row.date) ?? row.createdAt.toISOString().slice(0, 10);
    let already = sentRef(row.extra);
    if (!already) {
      for (const batch of batches) {
        if (batch.updatedAt.toISOString().slice(0, 10) < date) continue;
        const lines = readTransferLines(batch.lines).filter((line) => line.sens === "C" && nameSimilarity(`${line.nom} ${line.prenom}`, row.beneficiaire) >= 0.99);
        const total = lines.reduce((sum, line) => sum + line.montant, 0);
        if (lines.length && (lines.some((line) => Math.abs(line.montant - decimalToNumber(row.montant)) < 0.01) || Math.abs(total - decimalToNumber(row.montant)) < 0.01)) {
          already = batch.ref || batch.fichier;
          break;
        }
      }
    }
    requests.push({
      id: row.id,
      ref: row.ref,
      date,
      beneficiaire: row.beneficiaire,
      pieces: jsonList(row.pieces),
      montant: decimalToNumber(row.montant),
      product,
      alreadySent: already,
      old: date < limit,
      selected: ids !== null && !already,
      ribMissing: ribsOfName(ribs, row.beneficiaire).length === 0,
    });
  }
  return ok({ requests, others });
}

/** Comptes du référentiel dont l'un des noms est celui du bénéficiaire. */
function ribsOfName<T extends { noms: string[] }>(ribs: readonly T[], beneficiaire: string): T[] {
  return ribs.filter((rib) => rib.noms.some((name) => nameSimilarity(name, beneficiaire) >= 0.99 && nameSimilarity(beneficiaire, name) >= 0.99));
}

/** Nom et prénom tels qu'ils figurent dans les envois déjà faits pour ce compte. */
function namesFromHistory(key: string, batches: Array<{ lines: Prisma.JsonValue }>): { nom: string; prenom: string } | null {
  let single: string | null = null;
  for (const batch of batches) {
    for (const line of readTransferLines(batch.lines)) {
      if (line.sens !== "C" || `${line.banque}${line.compte}` !== key) continue;
      if (line.nom && line.prenom) return { nom: line.nom, prenom: line.prenom };
      if (line.nom && !single) single = line.nom;
    }
  }
  return single ? splitName(single) : null;
}

/** Calcule les lignes de virement de la fiche (un prestataire par ligne si `grouped`). */
export async function computeSheet(actor: AuthUser, input: SheetInput): Promise<ActionResult<{ lines: SheetLine[]; total: number; transfers: number; problems: number }>> {
  const guard = requireAccess(actor, "VIR");
  if (!guard.success) return guard;
  const [requests, ribRows, batches] = await Promise.all([
    db.paymentRequest.findMany({ where: { id: { in: input.requestIds } } }),
    db.providerRib.findMany({ where: { status: { not: "supprime" }, rib: { not: "" } } }),
    db.transferBatch.findMany({ where: { status: { not: "rejete" } }, select: { lines: true } }),
  ]);
  const ribs = ribRows.map((rib) => ({ ...rib, noms: jsonList(rib.noms), types: jsonList(rib.types) }));
  const productCode = input.product;
  const groups = new Map<string, { beneficiaire: string; requests: typeof requests; montant: number }>();
  for (const request of requests) {
    if (productOfRequest(request.produit) !== productCode) continue;
    const key = input.grouped ? upperPlain(request.beneficiaire).trim() : request.id;
    const group = groups.get(key) ?? { beneficiaire: request.beneficiaire.trim(), requests: [], montant: 0 };
    group.requests.push(request);
    group.montant = round2(group.montant + decimalToNumber(request.montant));
    groups.set(key, group);
  }
  const lines: SheetLine[] = [];
  for (const group of groups.values()) {
    const key = `${productCode}|${upperPlain(group.beneficiaire)}`;
    const override = input.overrides[key] ?? {};
    const sameName = ribsOfName(ribs, group.beneficiaire);
    const preferred = sameName.filter((rib) => rib.types.includes(productCode));
    const candidates = preferred.length ? preferred : sameName;
    const account = override.accountId ? (ribs.find((rib) => rib.id === override.accountId) ?? null) : candidates.length === 1 ? (candidates[0] ?? null) : null;
    const rib = (override.rib ?? "").replace(/\D/g, "") || account?.rib || "";
    const parts = ribParts(rib);
    const known = parts ? (ribs.find((entry) => entry.key === `${parts.banque}${parts.compte}`) ?? account) : account;
    const fromHistory = known ? namesFromHistory(known.key, batches) : null;
    const names = override.nom !== undefined ? { nom: override.nom, prenom: override.prenom ?? "" } : (fromHistory ?? splitName(group.beneficiaire));
    const adresse = override.adresse || known?.wilaya || group.requests.map((request) => request.adresse).find(Boolean) || "";
    let problem: SheetLine["problem"] = "";
    if (!rib && candidates.length > 1) problem = "choix";
    else if (!parts) problem = "rib";
    else if (!ribValid(rib)) problem = "cle";
    else if (!adresse) problem = "adr";
    else if (!names.nom.trim()) problem = "nom";
    let note = "";
    if (parts && !problem) {
      note = BANKS[parts.banque] ?? `Banque ${parts.banque}`;
      if (override.rib && !known) note += " · nouveau prestataire : RIB enregistré à la génération";
      else if (override.rib && account && account.rib !== rib) note += " · changement de RIB : à valider dans le référentiel";
    }
    lines.push({
      key,
      beneficiaire: group.beneficiaire,
      requestIds: group.requests.map((request) => request.id),
      requestRefs: group.requests.map((request) => request.ref),
      montant: group.montant,
      parts: splitAmount(group.montant),
      rib,
      ribSource: override.rib ? "saisi" : account ? "referentiel" : "",
      accountId: account?.id ?? null,
      candidates: candidates.map((entry) => ({ id: entry.id, rib: entry.rib, label: `${entry.rib} · ${entry.noms.join(" / ")}${entry.wilaya ? ` · ${entry.wilaya}` : ""}` })),
      nom: names.nom.toUpperCase(),
      prenom: names.prenom.toUpperCase(),
      adresse: adresse.toUpperCase(),
      bank: parts ? (BANKS[parts.banque] ?? "") : "",
      problem,
      note,
    });
  }
  lines.sort((a, b) => a.beneficiaire.localeCompare(b.beneficiaire, "fr"));
  return ok({
    lines,
    total: round2(lines.reduce((sum, line) => sum + line.montant, 0)),
    transfers: lines.reduce((sum, line) => sum + line.parts.length, 0),
    problems: lines.filter((line) => line.problem !== "").length,
  });
}

async function nextFileName(prefix: string): Promise<string> {
  const batches = await db.transferBatch.findMany({ where: { OR: [{ fichier: { startsWith: prefix } }, { ref: { startsWith: prefix } }] }, select: { fichier: true, ref: true } });
  let max = 0;
  const pattern = new RegExp(`^${prefix}_(\\d+)`, "i");
  for (const batch of batches) {
    const match = (batch.fichier || batch.ref).match(pattern);
    if (match?.[1]) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}_${max + 1}`;
}

/** Une demande de paiement est déjà partie dans un autre état de virements. */
class AlreadySentError extends Error {
  constructor(readonly ref: string) {
    super(`Demande ${ref} déjà envoyée`);
  }
}

/** Une demande de paiement archivée ne peut plus être payée par virement. */
class ArchivedRequestError extends Error {
  constructor(readonly ref: string) {
    super(`Demande ${ref} archivée`);
  }
}

/**
 * Génère l'état des virements d'un produit : enregistre l'envoi « en attente » (contrôlé) et marque les demandes « virement préparé »
 * en une seule transaction (tout ou rien), puis complète le référentiel RIB (nouveaux comptes, changements signalés).
 */
export async function generateSheet(actor: AuthUser, input: SheetInput): Promise<ActionResult<{ batchId: string; name: string; batches: Array<{ id: string; name: string }> }>> {
  const guard = requireAccess(actor, "VIR", "EDIT");
  if (!guard.success) return guard;
  const computed = await computeSheet(actor, input);
  if (!computed.success) return computed;
  const { lines } = computed.data;
  if (lines.length === 0) return fail("Aucun virement à générer pour ce produit.", "VALIDATION");
  if (computed.data.problems) return fail("Complétez ou confirmez les lignes signalées (RIB, clé, adresse, nom) avant de générer le fichier.", "VALIDATION");
  try {
    // Un fichier « Autre » fait uniquement de remboursements s'appelle VRMNT_REMBOURSEMENT_n.
    const requestRows = input.product === "C" ? await db.paymentRequest.findMany({ where: { id: { in: lines.flatMap((line) => line.requestIds) } }, select: { nature: true, extra: true } }) : [];
    const prefix = input.product === "C" && onlyRefunds(requestRows) ? REFUND_FILE : TRANSFER_PRODUCTS[input.product].file;
    const firstName = await nextFileName(prefix);
    const startNumber = Number(firstName.slice(prefix.length + 1));
    // La banque refuse deux virements au même bénéficiaire dans un fichier : la part n° k de chaque prestataire va dans le fichier n° k.
    const fileCount = Math.max(...lines.map((line) => line.parts.length));
    const today = todayIso();
    const knowledge = await loadKnowledge();
    // Tout ou rien : les états, et le marquage « envoyé » des demandes, s'écrivent dans la même transaction.
    // Une demande déjà envoyée (par un autre état généré entre-temps) arrête tout : pas de double paiement.
    const requestIds = [...new Set(lines.flatMap((line) => line.requestIds))];
    const created: Array<{ id: string; name: string }> = await db.$transaction(
      async (tx) => {
        const made: Array<{ id: string; name: string }> = [];
        const rows = await tx.paymentRequest.findMany({ where: { id: { in: requestIds } } });
        const archived = rows.find((row) => row.archived);
        if (archived) throw new ArchivedRequestError(archived.ref);
        const already = rows.find((row) => Boolean(obj(row.extra).virEnvoi));
        if (already) throw new AlreadySentError(already.ref);
        for (let k = 0; k < fileCount; k++) {
          const name = `${prefix}_${startNumber + k}`;
          const credits: TransferLine[] = [];
          for (const line of lines) {
            const amount = line.parts[k];
            const parts = ribParts(line.rib);
            if (amount === undefined || !parts) continue;
            credits.push({ row: 0, banque: parts.banque, agence: parts.agence, compte: parts.compte, cle: parts.cle, nom: line.nom, prenom: line.prenom, adresse: line.adresse, montant: amount, sens: "C" });
          }
          const fileTotal = round2(credits.reduce((sum, credit) => sum + credit.montant, 0));
          const stored: TransferLine[] = [
            { row: 2, banque: DONOR.banque, agence: DONOR.agence, compte: DONOR.compte, cle: DONOR.cle, nom: DONOR.nom, prenom: DONOR.prenom, adresse: DONOR.adresse, montant: fileTotal, sens: "D" },
            ...credits.map((credit, index) => ({ ...credit, row: index + 3 })),
          ];
          const analysis = analyseTransfer(stored, knowledge, { type: input.product, mois: MONTHS_FR[Number(today.slice(5, 7)) - 1] ?? "", fileName: `${name}.xlsx`, selfId: null });
          const batch = await tx.transferBatch.create({
            data: {
              legacyId: `env-${crypto.randomUUID()}`,
              ref: name,
              fichier: `${name}.xlsx`,
              type: input.product,
              annee: Number(today.slice(0, 4)),
              mois: MONTHS_FR[Number(today.slice(5, 7)) - 1] ?? "",
              debit: fileTotal,
              credit: fileTotal,
              nb: credits.length,
              status: "attente",
              verdict: analysis.verdict,
              lines: stored.map(storeTransferLine) as Prisma.InputJsonValue,
              extra: { src: "crm", cree: actor.name, demandes: k === 0 ? lines.flatMap((line) => line.requestIds) : [], ...(fileCount > 1 ? { partie: `${k + 1}/${fileCount}` } : {}) },
            },
          });
          made.push({ id: batch.id, name });
        }
        const sentName = made.map((entry) => entry.name).join(", ");
        for (const row of rows) {
          await tx.paymentRequest.update({ where: { id: row.id }, data: { extra: { ...obj(row.extra), virEnvoi: { ref: sentName, le: new Date().toISOString(), par: actor.name } } as Prisma.InputJsonObject } });
        }
        return made;
      },
      { timeout: 60000, maxWait: 10000 },
    );
    const name = created.map((entry) => entry.name).join(", ");
    const total = computed.data.total;
    const first = created[0];
    if (!first) return fail("L'état des virements n'a pas pu être généré.", "DATABASE");
    for (const line of lines) {
      if (line.ribSource !== "saisi") continue;
      const key = accountKey(line.rib);
      const name2 = `${line.nom} ${line.prenom}`.replace(/\s+/g, " ").trim();
      const existing = await db.providerRib.findFirst({ where: { key } });
      if (existing) {
        await db.providerRib.update({
          where: { id: existing.id },
          data: { noms: jsonList(existing.noms).includes(name2) ? jsonList(existing.noms) : [...jsonList(existing.noms), name2], types: jsonList(existing.types).includes(input.product) ? jsonList(existing.types) : [...jsonList(existing.types), input.product] },
        });
        continue;
      }
      const previous = line.accountId ? await db.providerRib.findUnique({ where: { id: line.accountId } }) : null;
      if (previous) {
        await db.providerRib.update({
          where: { id: previous.id },
          data: {
            status: "a_valider",
            extra: { ...obj(previous.extra), propose: { rib: line.rib, envoi: name, le: new Date().toISOString(), nom: name2, par: actor.id, parNom: actor.name } } as Prisma.InputJsonObject,
          },
        });
        await logAction(actor, "Changement de RIB signalé", `${name2} : ${previous.rib} → ${line.rib} (${name})`);
        continue;
      }
      await db.providerRib.create({
        data: {
          legacyId: `r${key}`,
          key,
          rib: line.rib,
          noms: [name2],
          types: [input.product],
          wilaya: line.adresse,
          status: actor.isAdmin ? "actif" : "a_valider",
          origine: `saisi pour ${name}`,
          extra: { nouveau: true },
        },
      });
      await logAction(actor, "RIB prestataire saisi", `${name2} – ${line.rib} (${name})`);
    }
    await logAction(actor, "État des virements généré", `${name} – ${TRANSFER_PRODUCTS[input.product].label} – ${computed.data.transfers} virement(s) – ${formatDA(total)}`);
    return ok({ batchId: first.id, name, batches: created });
  } catch (error) {
    if (error instanceof ArchivedRequestError) return fail(`La demande ${error.ref} est archivée : elle ne peut pas être payée. Retirez-la de la sélection et relancez le calcul.`, "CONFLICT");
    if (error instanceof AlreadySentError) return fail(`La demande ${error.ref} a déjà été envoyée dans un autre état de virements. Rien n'a été généré : relancez le calcul.`, "CONFLICT");
    console.error("[virements] génération :", error);
    return fail("L'état des virements n'a pas pu être généré.", "DATABASE");
  }
}

/** Résultat de la reprise d'une correction de montant dans l'état des virements. */
export interface TransferSyncResult {
  /** Référence de l'état corrigé ; vide si aucun état lié n'a été trouvé. */
  ref: string;
  /** Vrai si l'état était validé : il repasse « en attente » et doit être revalidé puis renvoyé à la banque. */
  wasValidated: boolean;
  /** Vrai si la ligne n'a pas pu être identifiée sans doute (à corriger à la main). */
  manual: boolean;
}

/**
 * Reprend dans l'état des virements le nouveau montant d'une demande de paiement corrigée : la ligne du bénéficiaire est modifiée,
 * le total (ligne débitrice et crédit) recalculé, le contrôle refait. Un état validé repasse « en attente » pour être revalidé.
 */
export async function syncTransferAmount(
  actor: AuthUser,
  change: { ref: string; beneficiaire: string; before: number; after: number; sent: string },
): Promise<TransferSyncResult> {
  const none: TransferSyncResult = { ref: "", wasValidated: false, manual: false };
  try {
    const batches = await db.transferBatch.findMany({ where: { status: { not: "rejete" } } });
    const names = change.sent ? change.sent.split(",").map((part) => part.trim()).filter(Boolean) : [];
    const pool = names.length ? batches.filter((batch) => names.includes(batch.ref) || names.includes(batch.fichier)) : batches;
    const matches: Array<{ batch: TransferBatch; lines: TransferLine[]; index: number }> = [];
    for (const batch of pool) {
      const lines = readTransferLines(batch.lines);
      lines.forEach((line, index) => {
        if (line.sens === "C" && nameSimilarity(`${line.nom} ${line.prenom}`, change.beneficiaire) >= 0.99 && Math.abs(line.montant - change.before) < 0.01) matches.push({ batch, lines, index });
      });
    }
    if (matches.length === 0) return change.sent ? { ref: change.sent, wasValidated: false, manual: true } : none;
    const first = matches[0];
    if (!first || (matches.length > 1 && !change.sent)) return { ref: matches.map((match) => match.batch.ref).join(", "), wasValidated: false, manual: true };
    const { batch, lines, index } = first;
    const delta = round2(change.after - change.before);
    const target = lines[index];
    if (!target) return { ref: batch.ref, wasValidated: false, manual: true };
    target.montant = round2(change.after);
    const total = round2(lines.filter((line) => line.sens === "C").reduce((sum, line) => sum + line.montant, 0));
    const oldTotal = round2(total - delta);
    for (const line of lines) if (line.sens === "D" && Math.abs(line.montant - oldTotal) < 0.01) line.montant = total;
    const debit = round2(lines.filter((line) => line.sens === "D").reduce((sum, line) => sum + line.montant, 0));
    const knowledge = await loadKnowledge();
    const analysis = analyseTransfer(lines, knowledge, { type: batch.type === "A" || batch.type === "B" || batch.type === "C" ? batch.type : "auto", mois: batch.mois, fileName: batch.fichier, selfId: batch.id });
    const wasValidated = batch.status === "valide";
    const history = Array.isArray(obj(batch.extra).corrections) ? (obj(batch.extra).corrections as unknown[]) : [];
    await db.transferBatch.update({
      where: { id: batch.id },
      data: {
        lines: lines.map(storeTransferLine) as Prisma.InputJsonValue,
        credit: total,
        debit: debit || total,
        verdict: analysis.verdict,
        status: wasValidated ? "attente" : batch.status,
        extra: { ...obj(batch.extra), corrections: [...history, { le: new Date().toISOString(), par: actor.name, beneficiaire: change.beneficiaire, avant: change.before, apres: change.after }] } as Prisma.InputJsonObject,
      },
    });
    await logAction(actor, "État des virements corrigé", `${batch.ref} – ${change.beneficiaire} : ${formatDA(change.before)} → ${formatDA(change.after)}${wasValidated ? " – repasse en attente de validation" : ""}`);
    return { ref: batch.ref, wasValidated, manual: false };
  } catch (error) {
    console.error("[virements] reprise du montant corrigé impossible :", error);
    return { ref: change.sent, wasValidated: false, manual: true };
  }
}
