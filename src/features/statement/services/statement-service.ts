import { checkPaymentDate } from "@/features/payment-requests/services/payment-date-check";
import { db } from "@/lib/db";
import { jsonArrayIsEmpty, jsonArrayIsNotEmpty, jsonList } from "@/lib/json-list";
import { alignStatementTitles } from "@/features/statement/services/title-service";
import { readWorkbook } from "@/lib/spreadsheet";
import type { Prisma } from "@/generated/prisma/client";
import { can, requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { isSplit, paymentOptions, remaining, settle, toPayable, type PayableInvoice, type PaymentInfo, type PaymentPart } from "@/features/invoices/services/invoice-balance";
import { writeExtra } from "@/features/invoices/services/invoice-extra";
import { decimalToNumber } from "@/features/invoices/services/invoice-mapper";
import { isPayrollInvoice, moduleForSens } from "@/features/invoices/services/invoice-rules";
import { ensureCaatAdvance } from "@/features/invoices/services/caat-advances";
import { cumulForLines, cumulLineIds } from "@/features/statement/services/cumul";
import { logAction } from "@/features/journal/services/journal-service";
import { recordStatementBalance } from "@/features/treasury/services/treasury-import";
import { IGNORE_MOTIFS, type ApplyProposalsInput, type RejectProposalsInput, type AssignCaatInput, type AssignCaatMonthsInput, type IgnoreLineInput, AssignLineInput, AssignSearchInput, CreateFromLineInput, StatementQuery } from "@/features/statement/schemas";
import { strongHrMatches, type HrBankEntry } from "@/features/hr/lib/hr-bank-match";
import { loadActiveRemises } from "@/features/cheques/services/cheque-remise-service";
import { analyseLines, bankBranch, branchCompat, inFamily, paidEntries } from "@/features/statement/services/statement-matching";
import {
  BANK_FEE_PATTERN,
  PAYROLL_PATTERN,
  aliasKnownKeys,
  baseLineKey,
  SALARY_WORD,
  detectHeaderRow,
  guessMapping,
  previewRows,
  readStatementLines,
  statementLineKey,
} from "@/features/statement/services/statement-parser";
import type {
  AssignCandidate,
  BankFeeDTO,
  BankPaymentType,
  ColumnMapping,
  ParsedLine,
  StatementAnalysis,
  StatementLineDTO,
  StatementPreview,
} from "@/features/statement/types";
import { productLabel } from "@/features/transfers/services/transfer-lines";
import { branchKey, partnerOfCategory, productOfCategory, sameBranch, type PartnerKey } from "@/features/statement/lib/partner-choice";
import { branchLabel } from "@/features/invoices/services/branch";
import { fail, ok, type ActionResult, type Paginated } from "@/types";
import { round2 } from "@/utils/amounts";
import { dayGap, fromIsoDate, shiftIsoDate, todayIso, toIsoDate } from "@/utils/dates";
import { recordPayrollInHr } from "@/features/hr/services/hr-service";
import { formatDA, formatDate } from "@/utils/format";
import { missionPeople, namesMissionPerson } from "@/features/statement/lib/mission-people";
import { upperPlain } from "@/utils/text";
import { processEach } from "@/features/statement/lib/batch";
import { feesToStore, summariseFees } from "@/features/statement/lib/bank-fees";
import { lineGap, type GapRef, type LineGap } from "@/features/statement/lib/line-gap";

const PAGE_SIZE = 50;

/** Fichier envoyé par le navigateur. */
export interface UploadedFile {
  name: string;
  bytes: Uint8Array;
}

/** Mode de paiement bancaire → mode de règlement d'une facture. */
export function bankTypeToMode(type: string): PaymentInfo["mode"] {
  if (type === "CHEQUE") return "CHEQUE";
  if (type === "VIRMT") return "VIREMENT";
  if (type === "VRSMT") return "VERSEMENT";
  return null;
}

function guardEdit(actor: AuthUser): ActionResult<true> {
  return requireAccess(actor, "RELEVE", "EDIT");
}

function firstSheetRows(file: UploadedFile): ActionResult<{ rows: ReturnType<typeof readWorkbook>[number]["rows"] }> {
  try {
    const sheets = readWorkbook(file.bytes);
    const first = sheets[0];
    if (!first || first.rows.length === 0) return fail("Le fichier est vide.", "VALIDATION");
    return ok({ rows: first.rows });
  } catch (error) {
    console.error("[releve] lecture du fichier :", error);
    return fail("Ce fichier n'a pas pu être lu. Exportez le relevé en Excel ou CSV depuis votre banque en ligne.", "VALIDATION");
  }
}

/** Lit le fichier de la banque et propose la correspondance des colonnes. */
export async function previewStatement(actor: AuthUser, file: UploadedFile): Promise<ActionResult<StatementPreview>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const sheet = firstSheetRows(file);
  if (!sheet.success) return sheet;
  const headerRow = detectHeaderRow(sheet.data.rows);
  const headers = (sheet.data.rows[headerRow] ?? []).map((cell, index) => (cell === null || cell === undefined || String(cell).trim() === "" ? `Colonne ${index + 1}` : String(cell).trim()));
  return ok({
    fileName: file.name,
    headerRow,
    headers,
    mapping: guessMapping(headers),
    sample: previewRows(sheet.data.rows, headerRow + 1, 5),
    rowCount: Math.max(0, sheet.data.rows.length - headerRow - 1),
  });
}

/** Envoi de virements résumé. */
export interface TransferRef {
  id: string;
  ref: string;
  type: string;
  nb: number;
  mois: string;
  debit: number;
}

/** Envois de virements non rejetés (pour reconnaître les débits globaux). */
export async function loadTransfers(): Promise<TransferRef[]> {
  const batches = await db.transferBatch.findMany({ where: { status: { not: "rejete" } }, select: { id: true, ref: true, type: true, nb: true, mois: true, debit: true } });
  return batches.map((batch) => ({ ...batch, debit: decimalToNumber(batch.debit) }));
}

/** Envois refusés pour cette ligne (« c'est un autre virement »). */
export function lineRefusals(extra: Prisma.JsonValue): string[] {
  if (extra && typeof extra === "object" && !Array.isArray(extra)) {
    const value = (extra as Record<string, unknown>).envoiNon;
    if (Array.isArray(value)) return value.map(String);
  }
  return [];
}

/** Envoi de virements dont le total débit est égal au montant de la ligne (au centime). */
export function transferForLine(line: { sens: "CREDIT" | "DEBIT"; montant: number }, transfers: TransferRef[], refused: string[]): TransferRef | null {
  if (line.sens !== "DEBIT") return null;
  return transfers.find((batch) => batch.debit > 0 && Math.abs(batch.debit - line.montant) < 0.01 && !refused.includes(batch.id)) ?? null;
}

async function linkedInvoiceIds(): Promise<Set<string>> {
  const lines = await db.bankStatementLine.findMany({ where: { invoiceRefs: jsonArrayIsNotEmpty() }, select: { invoiceRefs: true } });
  const legacy = new Set(lines.flatMap((line) => jsonList(line.invoiceRefs).map((ref) => ref.split(":")[0] ?? "")).filter((ref) => ref && !ref.startsWith("rh")));
  if (legacy.size === 0) return new Set();
  const rows = await db.invoice.findMany({ where: { legacyId: { in: [...legacy] } }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

/**
 * Contrôle que les lignes reçues du navigateur n'ont pas été modifiées : la clé est celle du calcul habituel,
 * ou celle d'une ligne déjà enregistrée le même jour, avec le même sens et le même montant (libellé rallongé par la banque).
 */
async function lineKeysValid(lines: ReadonlyArray<{ key: string; date: string; sens: "CREDIT" | "DEBIT"; montant: number; libelle: string }>): Promise<boolean> {
  const odd = lines.filter((line) => statementLineKey(line) !== baseLineKey(line.key));
  if (odd.length === 0) return true;
  const rows = await db.bankStatementLine.findMany({ where: { legacyId: { in: odd.map((line) => line.key) } }, select: { legacyId: true, date: true, sens: true, montant: true } });
  const byKey = new Map(rows.map((row) => [row.legacyId, row]));
  return odd.every((line) => {
    const row = byKey.get(line.key);
    return Boolean(row) && toIsoDate(row?.date ?? null) === line.date && row?.sens === line.sens && Math.abs(decimalToNumber(row?.montant ?? 0) - line.montant) < 0.005;
  });
}

/** Enregistre (ou met à jour) une ligne de relevé à partir de sa clé stable. */
export async function upsertLine(line: ParsedLine, status: "A_TRAITER" | "RAPPROCHE" | "DEJA" | "IGNORE" | "AJOUTE", refs: string[], actor: AuthUser): Promise<void> {
  const date = fromIsoDate(line.date);
  if (!date) return;
  const data = {
    date,
    libelle: line.libelle,
    montant: line.montant,
    sens: line.sens,
    numero: line.numero,
    type: line.type,
    status,
    invoiceRefs: refs,
  };
  // Un titre déjà corrigé (rapprochement d'un envoi validé) n'est pas écrasé par un nouvel import du relevé.
  const [known] = await db.bankStatementLine.findMany({ where: { legacyId: { in: [line.key] } }, select: { extra: true } });
  const titled = Boolean(known?.extra && typeof known.extra === "object" && !Array.isArray(known.extra) && (known.extra as Record<string, unknown>).rapprocheEnvoi);
  const { libelle: bankLabel, ...withoutLabel } = data;
  await db.bankStatementLine.upsert({
    where: { legacyId: line.key },
    create: { legacyId: line.key, ...data, extra: { par: actor.name } },
    update: titled ? withoutLabel : { ...withoutLabel, libelle: bankLabel },
  });
}

/**
 * Analyse un relevé : lit les opérations, écarte les frais bancaires, reconnaît les lignes déjà importées,
 * propose les rapprochements avec les factures en attente et repère les paiements déjà enregistrés.
 * Les lignes sans correspondance sont enregistrées « à traiter » ; les paiements déjà présents « déjà enregistrés ».
 */
export async function analyseStatement(actor: AuthUser, file: UploadedFile, mapping: ColumnMapping): Promise<ActionResult<StatementAnalysis>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const sheet = firstSheetRows(file);
  if (!sheet.success) return sheet;
  // Trésorerie : le solde « Solde FIN AU » du relevé est enregistré dès que le fichier est lu, avant le rapprochement des lignes :
  // un relevé sans aucune ligne nouvelle (tout est déjà connu) met donc le solde à jour, et une lenteur ou une erreur du rapprochement ne le fait pas perdre.
  // N'altère ni ne bloque l'import (fichier non AGB : rien n'est écrit ; refus : tracé, import inchangé).
  const balance = await recordStatementBalance(actor, sheet.data.rows, file.name);
  const all = readStatementLines(sheet.data.rows, detectHeaderRow(sheet.data.rows), mapping);
  if (all.length === 0) return fail("Aucune ligne avec une date et un montant n'a été trouvée. Vérifiez les colonnes choisies.", "VALIDATION");
  const analysed = await analyseParsed(actor, all);
  if (analysed.success && balance.success) analysed.data.balance = balance.data;
  return analysed;
}

async function analyseParsed(actor: AuthUser, all: ParsedLine[]): Promise<ActionResult<StatementAnalysis>> {
  try {
    const fees = all.filter((line) => line.sens === "DEBIT" && BANK_FEE_PATTERN.test(upperPlain(line.libelle)));
    const keptRaw = all.filter((line) => !fees.includes(line));
    const storedFees = await storeBankFees(actor, fees);
    // La clé d'une ligne dépend de son libellé : un export plus détaillé ne doit pas recréer des lignes déjà classées.
    const sameDays = await db.bankStatementLine.findMany({
      where: { date: { in: [...new Set(keptRaw.map((line) => line.date))].flatMap((day) => fromIsoDate(day) ?? []) } },
      select: { legacyId: true, date: true, sens: true, montant: true, libelle: true },
    });
    const kept = aliasKnownKeys(
      keptRaw,
      sameDays.flatMap((row) => {
        const day = toIsoDate(row.date);
        return day ? [{ legacyId: row.legacyId, date: day, sens: row.sens, montant: decimalToNumber(row.montant), libelle: row.libelle }] : [];
      }),
    );
    const known = await db.bankStatementLine.findMany({ where: { legacyId: { in: kept.map((line) => line.key) } }, select: { legacyId: true, status: true } });
    const knownStatus = new Map(known.map((line) => [line.legacyId, line.status]));
    const fresh = kept.filter((line) => {
      const status = knownStatus.get(line.key);
      return !status || status === "A_TRAITER";
    });
    const alreadyImported = kept.length - fresh.length;
    const distinctKeys = new Set(kept.map((line) => line.key));
    const brandNew = [...distinctKeys].filter((key) => !knownStatus.has(key)).length;
    const transfers = await loadTransfers();
    const withoutBatch = fresh.filter((line) => !transferForLine(line, transfers, []));
    // Chèques déjà saisis dans l'onglet RH : n° de chèque lu dans le libellé bancaire et montant identique (règle forte).
    const hrCheques = await db.hrEntry.findMany({ where: { sens: "PAIEMENT", cheque: { not: "" } } });
    const hrChequeEntries: HrBankEntry[] = hrCheques.map((entry) => ({ id: entry.id, legacyId: entry.legacyId, sens: entry.sens, mode: "CHEQUE", cheque: entry.cheque, montant: decimalToNumber(entry.montant), date: toIsoDate(entry.date) }));
    const chequeMatches = strongHrMatches(withoutBatch.map((line) => ({ id: line.key, date: line.date, libelle: line.libelle, numero: line.numero, montant: line.montant, sens: line.sens })), hrChequeEntries);
    const salaryWords = withoutBatch.filter((line) => !chequeMatches.has(line.key) && SALARY_WORD.test(upperPlain(line.libelle)) && !PAYROLL_PATTERN.test(upperPlain(line.libelle)));
    // « VIRT DE SALAIRES » : paie seulement si une écriture RH de même montant existe ; sinon c'est un virement de prestataire.
    const salaryHr = salaryWords.length
      ? await db.hrEntry.findMany({ where: { date: { gte: fromIsoDate(shiftIsoDate(salaryWords.map((l) => l.date).sort()[0] ?? "2000-01-01", -10)) ?? undefined } } })
      : [];
    const isSalaryEntry = (line: ParsedLine): boolean =>
      salaryHr.some((entry) => Math.abs(decimalToNumber(entry.montant) - line.montant) <= 0.5 && entry.date !== null && dayGap(toIsoDate(entry.date) ?? line.date, line.date) <= 10);
    // Virements à une personne déjà payée en frais de mission (RH) : c'est de la paie, pas une facture fournisseur.
    const missionRows = withoutBatch.some((line) => line.sens === "DEBIT") ? await db.hrEntry.findMany({ where: { sens: "PAIEMENT", nature: { contains: "mission", mode: "insensitive" } }, select: { beneficiaire: true } }) : [];
    const people = missionPeople(missionRows.map((row) => row.beneficiaire));
    const payrollLines = withoutBatch.filter(
      (line) => !chequeMatches.has(line.key) && (PAYROLL_PATTERN.test(upperPlain(line.libelle)) || (salaryWords.includes(line) && isSalaryEntry(line)) || (line.sens === "DEBIT" && namesMissionPerson(line.libelle, people))),
    );
    const business = fresh.filter((line) => !payrollLines.includes(line) && !chequeMatches.has(line.key));

    const dates = business.map((line) => line.date).sort();
    const from = shiftIsoDate(dates[0] ?? "2000-01-01", -75);
    const [pendingRows, recordedRows, linked] = await Promise.all([
      db.invoice.findMany({ where: { status: "EN_ATTENTE", payroll: false } }),
      // Tous les règlements déjà saisis, à n'importe quelle date : le montant d'un virement est cherché partout.
      db.invoice.findMany({ where: { payroll: false, OR: [{ status: "REGLE" }, { status: "EN_ATTENTE", cheque: { not: "" } }] } }),
      linkedInvoiceIds(),
    ]);
    const pending = pendingRows.map(toPayable).filter((invoice) => can(actor, moduleForSens(invoice.sens), "EDIT"));
    const recorded = [...recordedRows.map(toPayable), ...pending.filter((invoice) => !recordedRows.some((row) => row.id === invoice.id) && (invoice.extra.regDebours || invoice.extra.regFrais || (invoice.extra.paiements ?? []).length > 0))];
    const remises = await loadActiveRemises();
    const result = analyseLines({
      remises,
      lines: business,
      pending,
      recorded,
      linkedInvoiceIds: linked,
      transferFor: (line) => transferForLine(line, transfers, [])?.ref ?? null,
    });

    // Lignes de paie : déjà enregistrées dans les écritures RH ?
    const hrRows = payrollLines.length
      ? await db.hrEntry.findMany({ where: { date: { gte: fromIsoDate(shiftIsoDate(payrollLines.map((l) => l.date).sort()[0] ?? from, -10)) ?? undefined } } })
      : [];
    const usedHr = new Set<string>();
    const hrRecorded: StatementAnalysis["recorded"] = [];
    const hrTodo: ParsedLine[] = [];
    // Débits déjà saisis dans l'onglet RH (même chèque, même montant) : « déjà enregistré », rien à créer.
    for (const line of withoutBatch) {
      const entryId = chequeMatches.get(line.key);
      const entry = entryId ? hrCheques.find((row) => row.id === entryId) : undefined;
      if (!entry) continue;
      usedHr.add(entry.id);
      // Le détail de la paie n'est montré qu'à l'accès RH.
      hrRecorded.push({ line, labels: [can(actor, "RH") ? `RH : ${entry.nature} ${entry.beneficiaire} (chèque ${entry.cheque})`.replace(/\s+/g, " ").trim() : "Déjà enregistré (paie)"] });
      await upsertLine(line, "DEJA", [`rh:${entry.legacyId}`], actor);
    }
    for (const line of payrollLines) {
      const match = hrRows.find(
        (entry) =>
          !usedHr.has(entry.id) &&
          Math.abs(decimalToNumber(entry.montant) - line.montant) <= 0.5 &&
          (entry.sens === "RETOUR") === (line.sens === "CREDIT") &&
          entry.date !== null &&
          dayGap(toIsoDate(entry.date) ?? line.date, line.date) <= 10,
      );
      if (match) {
        usedHr.add(match.id);
        hrRecorded.push({ line, labels: [`RH : ${match.nature} ${match.beneficiaire}`.trim()] });
        await upsertLine(line, "DEJA", [`rh:${match.legacyId}`], actor);
      } else {
        hrTodo.push(line);
      }
    }

    for (const line of [...result.todo, ...hrTodo]) {
      if (!knownStatus.has(line.key)) await upsertLine(line, "A_TRAITER", [], actor);
    }
    for (const match of result.recorded) {
      await upsertLine(match.line, "DEJA", match.parts.map(({ invoice, part }) => `${invoice.legacyId}:${part}`), actor);
    }
    await alignStatementTitles(actor);
    await logAction(
      actor,
      "Import du relevé bancaire",
      `${all.length} lignes : ${result.proposals.length} à valider, ${result.recorded.length + hrRecorded.length} déjà enregistrées, ${result.todo.length + hrTodo.length} à traiter`,
    );
    return ok({
      total: all.length,
      proposals: result.proposals,
      recorded: [...result.recorded.map(({ line, labels }) => ({ line, labels })), ...hrRecorded],
      todo: [...result.todo, ...hrTodo],
      alreadyImported,
      bankFees: { count: fees.length, amount: round2(fees.reduce((sum, line) => sum + line.montant, 0)), stored: storedFees },
      payrollLines: payrollLines.length,
      freshness: { brandNew, grouped: kept.length - distinctKeys.size },
    });
  } catch (error) {
    console.error("[releve] analyse :", error);
    return fail("L'analyse du relevé a échoué.", "DATABASE");
  }
}

/**
 * Enregistre les frais bancaires du fichier comme lignes « ignorées » (motif « Frais bancaires ») pour les retrouver dans la rubrique du même nom.
 * Un frais déjà en base (même date, même montant) n'est pas recréé, même si la banque a changé son libellé. Renvoie le nombre de frais ajoutés.
 */
async function storeBankFees(actor: AuthUser, fees: ParsedLine[]): Promise<number> {
  if (fees.length === 0) return 0;
  const days = [...new Set(fees.map((line) => line.date))].flatMap((day) => fromIsoDate(day) ?? []);
  const rows = await db.bankStatementLine.findMany({ where: { sens: "DEBIT", date: { in: days } }, select: { date: true, montant: true, libelle: true } });
  const existing = rows.flatMap((row) => {
    const day = toIsoDate(row.date);
    return day && BANK_FEE_PATTERN.test(upperPlain(row.libelle)) ? [{ date: day, montant: decimalToNumber(row.montant) }] : [];
  });
  const toAdd = feesToStore(fees, existing);
  if (toAdd.length === 0) return 0;
  const stamp = { le: new Date().toISOString(), nom: actor.name, par: actor.id };
  const created = await db.bankStatementLine.createMany({
    skipDuplicates: true,
    data: toAdd.flatMap((line) => {
      const date = fromIsoDate(line.date);
      return date
        ? [{ legacyId: line.key, date, libelle: line.libelle, montant: line.montant, sens: line.sens, numero: line.numero, type: line.type, status: "IGNORE" as const, invoiceRefs: [], extra: { par: stamp, motifIgnore: "frais_bancaires", noteIgnore: "", ignoreePar: actor.name, ignoreeLe: stamp.le } }]
        : [];
    }),
  });
  return created.count;
}

/** Rubrique « Frais bancaires » : lignes ignorées au motif « Frais bancaires », avec totaux par mois, pour une année. */
export async function listBankFees(actor: AuthUser, year: number): Promise<ActionResult<{ year: number; years: number[]; items: BankFeeDTO[]; summary: ReturnType<typeof summariseFees> }>> {
  const guard = requireAccess(actor, "RELEVE");
  if (!guard.success) return guard;
  try {
    const where: Prisma.BankStatementLineWhereInput = { status: "IGNORE", extra: { path: ["motifIgnore"], equals: "frais_bancaires" } };
    const rows = await db.bankStatementLine.findMany({ where, orderBy: [{ date: "desc" }, { importedAt: "desc" }], select: { id: true, date: true, libelle: true, montant: true, numero: true } });
    const all = rows.flatMap((row) => {
      const date = toIsoDate(row.date);
      return date ? [{ id: row.id, date, libelle: row.libelle, montant: decimalToNumber(row.montant), numero: row.numero }] : [];
    });
    const years = [...new Set(all.map((item) => Number(item.date.slice(0, 4))))].sort((a, b) => b - a);
    const items = all.filter((item) => item.date.startsWith(String(year)));
    return ok({ year, years, items, summary: summariseFees(items) });
  } catch (error) {
    console.error("[releve] frais bancaires :", error);
    return fail("Les frais bancaires n'ont pas pu être chargés.", "DATABASE");
  }
}

/**
 * Écarte des suggestions de rapprochement : chaque ligne est enregistrée « à traiter » (si elle n'est pas déjà rapprochée),
 * pour être affectée à la main aux bonnes factures, ajoutée au suivi ou ignorée.
 */
export async function rejectProposals(actor: AuthUser, input: RejectProposalsInput): Promise<ActionResult<{ lines: number }>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  try {
    if (!(await lineKeysValid(input.lines))) return fail("Une ligne du relevé a été modifiée : relancez l'analyse.", "VALIDATION");
    const known = await db.bankStatementLine.findMany({ where: { legacyId: { in: input.lines.map((line) => line.key) } }, select: { legacyId: true, status: true } });
    const locked = new Set(known.filter((row) => row.status !== "A_TRAITER").map((row) => row.legacyId));
    let done = 0;
    for (const line of input.lines) {
      if (locked.has(line.key)) continue;
      await upsertLine(line, "A_TRAITER", [], actor);
      done += 1;
    }
    await logAction(actor, "Suggestions de rapprochement écartées", `${done} ligne(s) mise(s) à traiter : ${input.lines.slice(0, 5).map((line) => `${formatDA(line.montant)} ${line.libelle.slice(0, 40)}`).join(" ; ")}${input.lines.length > 5 ? " …" : ""}`);
    return ok({ lines: done });
  } catch (error) {
    console.error("[releve] suggestions écartées :", error);
    return fail("Les lignes n'ont pas pu être mises à traiter.", "DATABASE");
  }
}

/** Relance le rapprochement sur toutes les lignes « à traiter » (après de nouvelles saisies). */
export async function recheckTodo(actor: AuthUser): Promise<ActionResult<StatementAnalysis>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const rows = await db.bankStatementLine.findMany({ where: { status: "A_TRAITER" } });
  if (rows.length === 0) return fail("Aucune ligne à revérifier.", "NOT_FOUND");
  const lines: ParsedLine[] = rows.map((row) => ({
    key: row.legacyId,
    date: toIsoDate(row.date) ?? "",
    libelle: row.libelle,
    montant: decimalToNumber(row.montant),
    sens: row.sens,
    type: (["CHEQUE", "VIRMT", "VRSMT"].includes(row.type) ? row.type : "") as BankPaymentType,
    numero: row.numero,
  }));
  return analyseParsed(actor, lines);
}

/** Applique un règlement à une facture dans une transaction et renvoie la référence « legacyId:partie ». */
async function settleInvoice(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  invoiceId: string,
  part: PaymentPart,
  payment: PaymentInfo,
  amount: number | undefined,
): Promise<ActionResult<string>> {
  const row = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!row) return fail("Facture introuvable.", "NOT_FOUND");
  const invoice = toPayable(row);
  if (!can(actor, moduleForSens(invoice.sens), "EDIT") || (invoice.payroll && !can(actor, "RH", "EDIT"))) {
    return fail(`Vous ne pouvez pas régler la facture ${invoice.numero || invoice.tiers}.`, "FORBIDDEN");
  }
  const options = paymentOptions(invoice, new Set());
  if (!options.some((option) => option.part === part)) return fail(`La facture ${invoice.numero || invoice.tiers} est déjà réglée.`, "CONFLICT");
  const tooEarly = await checkPaymentDate(jsonList(row.paymentRefs), payment.date, tx);
  if (tooEarly) return fail(`${invoice.numero || invoice.tiers} : ${tooEarly}`, "VALIDATION");
  const change = settle(invoice, part, payment, amount);
  // Écriture protégée : si quelqu'un a modifié la facture depuis sa lecture, on s'arrête (la transaction est annulée).
  const written = await tx.invoice.updateMany({
    where: { id: invoiceId, updatedAt: row.updatedAt },
    data: {
      status: change.status,
      dateOperation: fromIsoDate(change.dateOperation),
      mode: change.mode,
      cheque: change.cheque,
      ...(change.banque ? { banque: change.banque } : {}),
      extra: writeExtra(change.extra),
      updatedById: actor.id,
    },
  });
  if (written.count === 0) return fail(`La facture ${invoice.numero || invoice.tiers} vient d'être modifiée par une autre personne. Rechargez puis recommencez.`, "CONFLICT");
  return ok(`${invoice.legacyId}:${part}`);
}

/** Résultat de la validation d'un lot de propositions. */
export interface ApplyProposalsResult {
  invoices: number;
  lines: number;
  /** Clés des lignes du relevé validées (y compris celles déjà validées avant). */
  validated: string[];
  /** Lignes refusées, avec la raison : elles restent à l'écran, les autres sont enregistrées. */
  failures: Array<{ key: string; reason: string }>;
}

/**
 * Valide les propositions cochées : factures réglées à la date du relevé, lignes « rapprochées ».
 * Chaque proposition est traitée seule : un conflit sur l'une n'empêche pas les autres, et on peut relancer.
 */
export async function applyProposals(actor: AuthUser, input: ApplyProposalsInput): Promise<ActionResult<ApplyProposalsResult>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  let invoices = 0;
  let lines = 0;
  const outcome = await processEach(
    input.proposals,
    (proposal) => proposal.line.key,
    async (proposal) => {
      const line = proposal.line;
      if (!(await lineKeysValid([line]))) return "La ligne a été modifiée : relancez l'analyse.";
      // Déjà validée (clic répété, ou lot relancé après une erreur) : on ne règle pas deux fois.
      const known = await db.bankStatementLine.findUnique({ where: { legacyId: line.key }, select: { status: true } });
      if (known?.status === "RAPPROCHE") return null;
      const payment: PaymentInfo = { date: line.date, mode: bankTypeToMode(line.type), numero: line.numero };
      const single = proposal.items.length === 1 ? proposal.items[0] : undefined;
      let failure: string | null = null;
      const refs = await db
        .$transaction(async (tx) => {
          const done: string[] = [];
          for (const item of proposal.items) {
            const settled = await settleInvoice(tx, actor, item.invoiceId, item.part, payment, single ? line.montant : undefined);
            if (!settled.success) throw new Error(settled.error);
            done.push(settled.data);
          }
          return done;
        })
        .catch((error: unknown) => {
          failure = error instanceof Error && error.message ? error.message : "La validation a échoué.";
          return null;
        });
      if (failure !== null || refs === null) return failure ?? "La validation a échoué.";
      await upsertLine(line, "RAPPROCHE", refs, actor);
      invoices += refs.length;
      lines += 1;
      return null;
    },
  );
  for (const failure of outcome.failures) console.error("[releve] validation refusée :", failure.key, failure.reason);
  if (lines > 0) await logAction(actor, "Rapprochement du relevé", `${lines} paiement(s) validé(s), ${invoices} facture(s) réglée(s)${outcome.failures.length ? `, ${outcome.failures.length} refusé(s)` : ""}`);
  return ok({ invoices, lines, validated: outcome.done, failures: outcome.failures });
}

function motifOf(extra: Prisma.JsonValue): string {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return "";
  const { motifIgnore, noteIgnore } = extra as Record<string, unknown>;
  const label = typeof motifIgnore === "string" ? (IGNORE_MOTIFS as Record<string, string>)[motifIgnore] ?? "" : "";
  return label ? `${label}${typeof noteIgnore === "string" && noteIgnore ? ` : ${noteIgnore}` : ""}` : "";
}

function toLineDTO(
  row: Prisma.BankStatementLineGetPayload<Record<string, never>>,
  transfers: TransferRef[],
  twins: Map<string, string>,
  cumul: Array<{ numero: string; tiers: string; montant: number }> | null = null,
  gap: LineGap | null = null,
): StatementLineDTO {
  const montant = decimalToNumber(row.montant);
  const transfer = row.status === "A_TRAITER" ? transferForLine({ sens: row.sens, montant }, transfers, lineRefusals(row.extra)) : null;
  return {
    id: row.id,
    legacyId: row.legacyId,
    date: toIsoDate(row.date) ?? "",
    libelle: row.libelle,
    montant,
    sens: row.sens,
    type: row.type,
    numero: row.numero,
    status: row.status,
    invoiceRefs: jsonList(row.invoiceRefs),
    importedAt: row.importedAt.toISOString(),
    twinDate: twins.get(row.id) ?? null,
    motif: motifOf(row.extra),
    transfer: transfer ? { id: transfer.id, ref: transfer.ref, produit: productLabel(transfer.type), nb: transfer.nb, mois: transfer.mois } : null,
    payroll: PAYROLL_PATTERN.test(upperPlain(row.libelle)) || jsonList(row.invoiceRefs).some((ref) => ref.startsWith("rh:")),
    cumul,
    gap,
  };
}

/**
 * Contrôle des lignes rapprochées : pour chacune, ce que les factures rattachées ont reçu d'elle contre son montant.
 * Les lignes reliées à l'onglet RH ne sont pas contrôlées ici.
 */
async function gapsFor(rows: Array<Prisma.BankStatementLineGetPayload<Record<string, never>>>): Promise<Map<string, LineGap>> {
  const checked = rows.filter((row) => (row.status === "RAPPROCHE" || row.status === "DEJA" || row.status === "AJOUTE") && jsonList(row.invoiceRefs).length > 0 && !jsonList(row.invoiceRefs).some((ref) => ref.startsWith("rh")));
  const ids = [...new Set(checked.flatMap((row) => jsonList(row.invoiceRefs).map((ref) => ref.split(":")[0] ?? "")).filter(Boolean))];
  const invoices = new Map<string, PayableInvoice>();
  for (let i = 0; i < ids.length; i += 500) {
    for (const invoice of await db.invoice.findMany({ where: { legacyId: { in: ids.slice(i, i + 500) } } })) invoices.set(invoice.legacyId, toPayable(invoice));
  }
  const out = new Map<string, LineGap>();
  for (const row of checked) {
    const refs: GapRef[] = jsonList(row.invoiceRefs).map((ref) => {
      const [id = "", part = "tout"] = ref.split(":");
      const invoice = invoices.get(id);
      return {
        part: part === "debours" || part === "frais" ? part : "tout",
        invoice: invoice ? { status: invoice.status, montant: invoice.montant, debours: invoice.debours, frais: invoice.frais, paiements: (invoice.extra.paiements ?? []).map((payment) => ({ date: payment.date, type: payment.type, numero: payment.numero, montant: payment.montant })) } : null,
      };
    });
    const gap = lineGap({ libelle: row.libelle, numero: row.numero, date: toIsoDate(row.date) ?? "", montant: decimalToNumber(row.montant) }, refs);
    if (gap) out.set(row.id, gap);
  }
  return out;
}

/** Onglet « Écarts » : lignes rapprochées dont les factures rattachées ne correspondent pas au montant. */
export async function listLineGaps(actor: AuthUser): Promise<ActionResult<StatementLineDTO[]>> {
  const guard = requireAccess(actor, "RELEVE");
  if (!guard.success) return guard;
  try {
    const rows = await db.bankStatementLine.findMany({ where: { status: { in: ["RAPPROCHE", "DEJA", "AJOUTE"] }, NOT: { invoiceRefs: jsonArrayIsEmpty() } }, orderBy: [{ date: "desc" }] });
    const gaps = await gapsFor(rows);
    const flagged = rows.filter((row) => gaps.has(row.id)).slice(0, 300);
    return ok(flagged.map((row) => toLineDTO(row, [], new Map(), null, gaps.get(row.id) ?? null)));
  } catch (error) {
    console.error("[releve] écarts :", error);
    return fail("Les écarts n'ont pas pu être calculés.", "DATABASE");
  }
}

/** Lignes du relevé (filtrées, paginées) avec doublons probables et envois de virements reconnus. */
export async function listStatementLines(
  actor: AuthUser,
  query: StatementQuery,
): Promise<ActionResult<Paginated<StatementLineDTO> & { counts: Record<string, number>; canEdit: boolean }>> {
  const guard = requireAccess(actor, "RELEVE");
  if (!guard.success) return guard;
  const where: Prisma.BankStatementLineWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.sens ? { sens: query.sens } : {}),
    ...(query.month
      ? { date: { gte: fromIsoDate(`${query.month}-01`) ?? undefined, lt: fromIsoDate(shiftIsoDate(`${query.month}-28`, 7).slice(0, 8) + "01") ?? undefined } }
      : {}),
    ...(query.cumul ? { id: { in: await cumulLineIds() } } : {}),
    ...(query.q ? { OR: [{ libelle: { contains: query.q, mode: "insensitive" } }, { numero: { contains: query.q, mode: "insensitive" } }] } : {}),
  };
  try {
    const [total, rows, grouped, transfers] = await Promise.all([
      db.bankStatementLine.count({ where }),
      db.bankStatementLine.findMany({ where, orderBy: [{ date: "desc" }, { importedAt: "desc" }], skip: (query.page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
      db.bankStatementLine.groupBy({ by: ["status"], _count: { _all: true } }),
      loadTransfers(),
    ]);
    const twins = new Map<string, string>();
    const todo = rows.filter((row) => row.status === "A_TRAITER");
    if (todo.length) {
      const others = await db.bankStatementLine.findMany({
        where: { id: { notIn: todo.map((row) => row.id) }, montant: { in: todo.map((row) => row.montant) } },
        select: { id: true, date: true, libelle: true, montant: true, sens: true },
      });
      for (const row of todo) {
        const twin = others.find(
          (other) =>
            other.sens === row.sens &&
            Math.abs(decimalToNumber(other.montant) - decimalToNumber(row.montant)) <= 0.5 &&
            upperPlain(other.libelle) === upperPlain(row.libelle) &&
            dayGap(toIsoDate(other.date) ?? "", toIsoDate(row.date) ?? "") <= 20,
        );
        if (twin) twins.set(row.id, toIsoDate(twin.date) ?? "");
      }
    }
    const cumuls = await cumulForLines(rows.map((row) => ({ ...row, invoiceRefs: jsonList(row.invoiceRefs) })));
    const gaps = await gapsFor(rows);
    return ok({
      items: rows.map((row) => toLineDTO(row, transfers, twins, cumuls.get(row.id)?.parts ?? null, gaps.get(row.id) ?? null)),
      total,
      page: query.page,
      pageSize: PAGE_SIZE,
      pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      counts: Object.fromEntries(grouped.map((group) => [group.status, group._count._all])),
      canEdit: can(actor, "RELEVE", "EDIT"),
    });
  } catch (error) {
    console.error("[releve] liste :", error);
    return fail("Le relevé n'a pas pu être chargé.", "DATABASE");
  }
}

async function loadLine(id: string): Promise<ActionResult<Prisma.BankStatementLineGetPayload<Record<string, never>>>> {
  const row = await db.bankStatementLine.findUnique({ where: { id } });
  return row ? ok(row) : fail("Ligne du relevé introuvable.", "NOT_FOUND");
}

function describeLine(row: { date: Date; montant: Prisma.Decimal; libelle: string }): string {
  return `${formatDate(toIsoDate(row.date))} – ${formatDA(decimalToNumber(row.montant))} – ${row.libelle.slice(0, 80)}`;
}

/** Marque une ligne comme ignorée (hors suivi : frais, virements internes…). */
export async function ignoreLine(actor: AuthUser, input: IgnoreLineInput): Promise<ActionResult<true>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(input.lineId);
  if (!line.success) return line;
  const extra = { ...(line.data.extra && typeof line.data.extra === "object" && !Array.isArray(line.data.extra) ? (line.data.extra as Record<string, Prisma.JsonValue>) : {}), motifIgnore: input.motif, noteIgnore: input.note, ignoreePar: actor.name, ignoreeLe: new Date().toISOString() };
  await db.bankStatementLine.update({ where: { id: input.lineId }, data: { status: "IGNORE", extra: extra as Prisma.InputJsonObject } });
  await logAction(actor, "Relevé : ligne ignorée", `${describeLine(line.data)} — motif : ${IGNORE_MOTIFS[input.motif]}${input.note ? ` (${input.note})` : ""}`);
  return ok(true);
}

/** Remet une ligne « à traiter » (annule un rapprochement manuel ou un « ignorer »). Les factures ne sont pas modifiées. */
export async function reopenLine(actor: AuthUser, lineId: string): Promise<ActionResult<true>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(lineId);
  if (!line.success) return line;
  await db.bankStatementLine.update({ where: { id: lineId }, data: { status: "A_TRAITER", invoiceRefs: [] } });
  await logAction(actor, "Relevé : ligne remise à traiter", describeLine(line.data));
  return ok(true);
}

/** Résultat du détachement d'une ligne du relevé. */
export interface DetachResult {
  /** Factures remises en attente (règlement annulé). */
  undone: string[];
  /** Factures laissées telles quelles, avec la raison. */
  kept: string[];
}

/**
 * Détache une ligne du relevé : annule le règlement qu'elle avait enregistré sur chaque facture reliée
 * (facture remise en attente, avance CAAT remise à 0 DA) puis remet la ligne « à traiter ».
 * Une facture n'est pas touchée si un autre virement y est aussi relié ou si son règlement porte une autre date.
 */
export async function detachLine(actor: AuthUser, lineId: string): Promise<ActionResult<DetachResult>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(lineId);
  if (!line.success) return line;
  const row = line.data;
  if (row.status === "A_TRAITER") return fail("Cette ligne n'est reliée à aucune facture.", "VALIDATION");
  if (row.status === "AJOUTE") return fail("Cette ligne a créé une facture : supprimez la facture pour la détacher.", "VALIDATION");
  const date = toIsoDate(row.date) ?? "";
  const result: DetachResult = { undone: [], kept: [] };
  try {
    await db.$transaction(async (tx) => {
      const others = await tx.bankStatementLine.findMany({ where: { id: { not: row.id }, invoiceRefs: jsonArrayIsNotEmpty() }, select: { invoiceRefs: true } });
      const sharedWith = new Set(others.flatMap((other) => jsonList(other.invoiceRefs).map((ref) => ref.split(":")[0] ?? "")));
      for (const ref of jsonList(row.invoiceRefs)) {
        const [legacyId = "", part = "tout"] = ref.split(":");
        if (!legacyId || legacyId.startsWith("rh")) continue;
        const invoiceRow = await tx.invoice.findUnique({ where: { legacyId } });
        if (!invoiceRow) continue;
        const name = invoiceRow.numero || legacyId;
        if (sharedWith.has(legacyId)) {
          result.kept.push(`${name} (un autre virement y est aussi relié)`);
          continue;
        }
        const invoice = toPayable(invoiceRow);
        const extra = { ...invoice.extra };
        let touched = false;
        const clearDebours = part === "debours" || (part !== "frais" && isSplit(invoice));
        const clearFrais = part === "frais" || (part !== "debours" && isSplit(invoice));
        if (clearDebours && String(extra.regDebours ?? "").slice(0, 10) === date) {
          delete extra.regDebours;
          delete extra.payDebours;
          touched = true;
        }
        if (clearFrais && String(extra.regFrais ?? "").slice(0, 10) === date) {
          delete extra.regFrais;
          delete extra.payFrais;
          touched = true;
        }
        if (!isSplit(invoice) && (extra.paiements ?? []).some((payment) => payment.date === date)) {
          extra.paiements = (extra.paiements ?? []).filter((payment) => payment.date !== date);
          touched = true;
        }
        if (!isSplit(invoice) && invoice.status === "REGLE" && invoice.dateOperation === date) touched = true;
        if (!touched) {
          result.kept.push(`${name} (règlement d'une autre date : à vérifier)`);
          continue;
        }
        // La référence de paiement posée par ce virement part avec lui (sinon elle reste accrochée à une facture redevenue en attente).
        if (row.numero && extra.refPaiement === row.numero) delete extra.refPaiement;
        const data: Prisma.InvoiceUpdateInput = { extra: writeExtra(extra), status: "EN_ATTENTE", dateOperation: null, mode: null };
        if (invoice.extra.avance) data.montant = 0;
        await tx.invoice.update({ where: { id: invoiceRow.id }, data });
        result.undone.push(`${name}${invoice.extra.avance ? " (avance remise à 0 DA)" : ""}`);
      }
      await tx.bankStatementLine.update({ where: { id: row.id }, data: { status: "A_TRAITER", invoiceRefs: [] } });
    });
    await logAction(actor, "Relevé : affectation détachée", `${describeLine(row)} → remis en attente : ${result.undone.join(", ") || "aucune facture"}${result.kept.length ? ` ; laissées : ${result.kept.join(", ")}` : ""}`);
    return ok(result);
  } catch (error) {
    console.error("[releve] détachement :", error);
    return fail("Le détachement n'a pas pu être enregistré.", "DATABASE");
  }
}

/**
 * Factures proposées pour affecter manuellement une ligne : en attente ET déjà réglées (le montant est cherché partout).
 * Sans recherche : montant exact d'abord, puis même succursale. Avec `q` : montant, succursale, nom ou n° de facture.
 */
export async function assignCandidates(actor: AuthUser, input: AssignSearchInput): Promise<ActionResult<AssignCandidate[]>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(input.lineId);
  if (!line.success) return line;
  const montant = decimalToNumber(line.data.montant);
  const lineBranch = bankBranch(line.data.libelle);
  const rows = await db.invoice.findMany({ where: { sens: line.data.sens, status: { not: "ANNULE" }, ...(can(actor, "RH") ? {} : { payroll: false }) } });
  const invoices = rows.map(toPayable);
  type Entry = { invoice: PayableInvoice; part: PaymentPart; amount: number; paid: boolean };
  const entries: Entry[] = [
    ...invoices.filter((invoice) => invoice.status === "EN_ATTENTE").flatMap((invoice) => {
      // Avance CAAT créée sans montant : elle prend le montant du virement reçu.
      if (line.data.sens === "CREDIT" && invoice.extra.avance && invoice.montant === 0) return [{ invoice, part: "tout" as PaymentPart, amount: montant, paid: false }];
      return paymentOptions(invoice, new Set()).map((option) => ({ invoice, part: option.part, amount: option.amount, paid: false }));
    }),
    ...paidEntries(invoices).map((entry) => ({ invoice: entry.invoice, part: entry.part, amount: entry.amount, paid: true })),
  ];
  const label = (entry: Entry): string => {
    const { invoice, part } = entry;
    const suffix = part === "debours" ? " (débours)" : part === "frais" ? " (frais)" : "";
    const branch = invoice.succursale ? ` · ${invoice.succursale}` : "";
    return `${invoice.tiers || invoice.categorie}${invoice.numero ? ` · ${invoice.numero}` : ""}${branch}${invoice.dateFacture ? ` · ${formatDate(invoice.dateFacture)}` : ""}${suffix}`;
  };
  // Parcours guidé : seules les factures du partenaire, du produit et de la succursale choisis sont montrées.
  const choice = entries.filter((entry) => {
    if (input.partenaire && partnerOfCategory(entry.invoice.categorie) !== input.partenaire) return false;
    if (input.produit && productOfCategory(entry.invoice.categorie) !== input.produit) return false;
    if (input.succursale && !sameBranch(branchLabel(entry.invoice), input.succursale)) return false;
    return true;
  });
  const guided = Boolean(input.partenaire);
  const query = upperPlain(input.q).trim();
  const typed = Number(input.q.replace(/[\s\u00a0]/g, "").replace(",", "."));
  const hasAmount = query !== "" && Number.isFinite(typed) && typed > 0;
  let pool = choice;
  if (query) {
    const words = query.split(/\s+/).filter(Boolean);
    pool = entries.filter((entry) => {
      if (hasAmount && (Math.abs(entry.amount - typed) <= 0.5 || String(entry.amount.toFixed(2)).replace(".", "").includes(String(typed).replace(".", "")))) return true;
      const text = upperPlain(
        `${entry.invoice.tiers} ${entry.invoice.categorie} ${entry.invoice.numero} ${entry.invoice.libelle} ${entry.invoice.succursale} ${entry.invoice.cheque} ${entry.invoice.extra.factureDebours ?? ""} ${entry.invoice.extra.factureFrais ?? ""}`,
      );
      return words.every((word) => text.includes(word));
    });
  }
  const rank = (entry: Entry): number =>
    (Math.abs(entry.amount - montant) <= 0.5 ? 0 : 100) + (branchCompat(lineBranch, entry.invoice) === "ok" ? 0 : branchCompat(lineBranch, entry.invoice) === "inconnue" ? 5 : 20) + (inFamily(line.data.libelle, entry.invoice) ? 0 : 10) + (entry.paid ? 1 : 0);
  const sorted = pool
    .filter((entry) => (query || guided ? true : Math.abs(entry.amount - montant) <= 0.5 || !entry.paid))
    .sort((a, b) => rank(a) - rank(b) || Math.abs(a.amount - montant) - Math.abs(b.amount - montant))
    .slice(0, 80);
  return ok(sorted.map((entry) => ({ invoiceId: entry.invoice.id, part: entry.part, amount: entry.amount, partenaire: partnerOfCategory(entry.invoice.categorie), produit: productOfCategory(entry.invoice.categorie), branche: branchKey(branchLabel(entry.invoice)), exact: Math.abs(entry.amount - montant) <= 0.5, paid: entry.paid, label: label(entry) })));
}

/**
 * Affecte une ligne à une ou plusieurs factures : chacune passe réglée à la date du relevé.
 * Une seule facture plus élevée que le paiement reçoit un paiement partiel.
 */
export async function assignLine(actor: AuthUser, input: AssignLineInput): Promise<ActionResult<{ invoices: number }>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(input.lineId);
  if (!line.success) return line;
  const row = line.data;
  const montant = decimalToNumber(row.montant);
  const date = toIsoDate(row.date) ?? "";
  const payment: PaymentInfo = { date, mode: bankTypeToMode(row.type), numero: row.numero };
  try {
    const refs = await db.$transaction(async (tx) => {
      const out: string[] = [];
      let left = montant;
      for (const item of input.items) {
        let invoiceRow = await tx.invoice.findUnique({ where: { id: item.invoiceId } });
        if (!invoiceRow) throw new Error("Facture introuvable.");
        if (item.paid) {
          // Règlement déjà enregistré : on relie seulement la ligne du relevé, la facture ne change pas.
          const paidAmount = item.part === "debours" ? (decimalToNumber(invoiceRow.debours) ?? 0) : item.part === "frais" ? (decimalToNumber(invoiceRow.frais) ?? 0) : decimalToNumber(invoiceRow.montant);
          out.push(`${invoiceRow.legacyId}:${item.part}`);
          left = round2(left - paidAmount);
          continue;
        }
        if (item.part === "tout" && row.sens === "CREDIT" && decimalToNumber(invoiceRow.montant) === 0 && toPayable(invoiceRow).extra.avance) {
          // Avance CAAT sans montant : elle reçoit le montant du virement du relevé.
          invoiceRow = await tx.invoice.update({ where: { id: invoiceRow.id }, data: { montant: Math.max(0, left) } });
        }
        const due = item.part === "tout" ? remaining(toPayable(invoiceRow)) || decimalToNumber(invoiceRow.montant) : item.part === "debours" ? decimalToNumber(invoiceRow.debours) ?? 0 : decimalToNumber(invoiceRow.frais) ?? 0;
        const amount = round2(Math.min(due, Math.max(0, left)));
        const settled = await settleInvoice(tx, actor, item.invoiceId, item.part, payment, item.part === "tout" ? amount : undefined);
        if (!settled.success) throw new Error(settled.error);
        out.push(settled.data);
        left = round2(left - due);
      }
      await tx.bankStatementLine.update({ where: { id: row.id }, data: { status: input.items.every((item) => item.paid) ? "DEJA" : "RAPPROCHE", invoiceRefs: out } });
      return out;
    });
    await logAction(actor, "Relevé : paiement affecté", `${describeLine(row)} → ${refs.length} facture(s)`);
    return ok({ invoices: refs.length });
  } catch (error) {
    console.error("[releve] affectation :", error);
    return fail(error instanceof Error ? error.message : "L'affectation a échoué.", "CONFLICT");
  }
}

/** Facture en attente proposée pour y rapprocher plusieurs virements reçus. */
export interface InvoiceForLines {
  invoiceId: string;
  label: string;
  /** Reste à régler. */
  remaining: number;
  /** Le reste à régler est égal au total des virements cochés. */
  exact: boolean;
}

/** Recherche des factures clients en attente (nom, n° de facture, succursale, libellé ou montant) pour y rapprocher plusieurs virements. */
export async function searchInvoicesForLines(actor: AuthUser, input: { q: string; partenaire?: PartnerKey; succursale?: string; total?: number }): Promise<ActionResult<InvoiceForLines[]>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const rows = await db.invoice.findMany({ where: { sens: "CREDIT", status: "EN_ATTENTE", payroll: false }, orderBy: { dateFacture: "desc" } });
  const words = upperPlain(input.q).split(/\s+/).filter(Boolean);
  const typed = Number(input.q.replace(/[\s\u00a0]/g, "").replace(",", "."));
  const out: InvoiceForLines[] = [];
  for (const row of rows) {
    const invoice = toPayable(row);
    const left = remaining(invoice);
    if (left <= 0.5 || isSplit(invoice)) continue;
    if (input.partenaire && partnerOfCategory(invoice.categorie) !== input.partenaire) continue;
    if (input.succursale && !sameBranch(branchLabel(invoice), input.succursale)) continue;
    const text = upperPlain(`${invoice.tiers} ${invoice.categorie} ${invoice.numero} ${invoice.libelle} ${invoice.succursale}`);
    const byAmount = Number.isFinite(typed) && typed > 0 && Math.abs(Math.max(invoice.montant, left) - typed) <= 0.5;
    if (words.length > 0 && !byAmount && !words.every((word) => text.includes(word))) continue;
    const branch = invoice.succursale ? ` · ${invoice.succursale}` : "";
    const exact = input.total !== undefined && input.total > 0 && Math.abs(left - input.total) <= 0.5;
    out.push({ invoiceId: invoice.id, label: `${invoice.tiers || invoice.categorie}${invoice.numero ? ` · ${invoice.numero}` : ""}${branch} · ${invoice.libelle}`, remaining: left, exact });
  }
  // La facture au même montant que le total coché d'abord, puis celles qui peuvent encore le recevoir.
  const total = input.total ?? 0;
  const rank = (entry: InvoiceForLines): number => (entry.exact ? 0 : entry.remaining >= total - 0.5 ? 1 : 2);
  return ok(out.sort((a, b) => rank(a) - rank(b)).slice(0, 40));
}

/**
 * Rapproche plusieurs virements reçus d'une même facture : chaque virement est enregistré comme un paiement partiel
 * (le dernier solde la facture). Le total des virements ne peut pas dépasser le reste à régler.
 * Les règles de règlement sont celles d'une affectation habituelle (`settle`).
 */
export async function assignLinesToInvoice(actor: AuthUser, input: { lineIds: string[]; invoiceId: string }): Promise<ActionResult<{ lines: number; remaining: number }>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const ids = [...new Set(input.lineIds)];
  const rows = await db.bankStatementLine.findMany({ where: { id: { in: ids } } });
  if (rows.length !== ids.length) return fail("Une ligne du relevé est introuvable.", "NOT_FOUND");
  const bad = rows.find((row) => row.sens !== "CREDIT" || row.status !== "A_TRAITER");
  if (bad) return fail(`Le virement du ${formatDate(toIsoDate(bad.date))} (${formatDA(decimalToNumber(bad.montant))}) n'est pas un paiement reçu « à traiter ».`, "CONFLICT");
  const ordered = [...rows].sort((a, b) => a.date.getTime() - b.date.getTime() || a.numero.localeCompare(b.numero));
  const total = round2(ordered.reduce((sum, row) => sum + decimalToNumber(row.montant), 0));
  try {
    const result = await db.$transaction(async (tx) => {
      const first = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
      if (!first) throw new Error("Facture introuvable.");
      const before = toPayable(first);
      if (before.status !== "EN_ATTENTE") throw new Error("Cette facture n'est plus en attente de paiement.");
      if (isSplit(before)) throw new Error("Cette facture a deux parties (débours et frais) : utilisez l'affectation ligne par ligne.");
      const due = remaining(before);
      if (total > due + 0.5) throw new Error(`Le total des virements (${formatDA(total)}) dépasse le reste à régler de la facture (${formatDA(due)}).`);
      const refs: string[] = [];
      for (const row of ordered) {
        const montant = decimalToNumber(row.montant);
        const fresh = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
        if (!fresh) throw new Error("Facture introuvable.");
        const amount = round2(Math.min(remaining(toPayable(fresh)), montant));
        const payment: PaymentInfo = { date: toIsoDate(row.date) ?? "", mode: bankTypeToMode(row.type), numero: row.numero };
        const settled = await settleInvoice(tx, actor, input.invoiceId, "tout", payment, amount);
        if (!settled.success) throw new Error(settled.error);
        await tx.bankStatementLine.update({ where: { id: row.id }, data: { status: "RAPPROCHE", invoiceRefs: [settled.data] } });
        refs.push(row.numero || formatDA(montant));
      }
      const last = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
      return { name: `${before.numero || before.tiers}`, left: last ? remaining(toPayable(last)) : 0, refs };
    });
    await logAction(actor, "Relevé : plusieurs virements rapprochés d'une facture", `${result.name} – ${ordered.length} virement(s) (${result.refs.join(", ")}) – ${formatDA(total)}`);
    return ok({ lines: ordered.length, remaining: result.left });
  } catch (error) {
    console.error("[releve] rapprochement groupé :", error);
    return fail(error instanceof Error ? error.message : "Le rapprochement a échoué.", "CONFLICT");
  }
}

/** Crée la facture correspondant à un paiement absent du suivi (réglée à la date du relevé). */
export async function createInvoiceFromLine(actor: AuthUser, input: CreateFromLineInput): Promise<ActionResult<{ invoiceId: string }>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(input.lineId);
  if (!line.success) return line;
  const row = line.data;
  const access = requireAccess(actor, moduleForSens(row.sens), "EDIT");
  if (!access.success) return access;
  const payroll = isPayrollInvoice(input.categorie, input.nature);
  if (payroll && !can(actor, "RH", "EDIT")) return fail("Les lignes de paie sont réservées à l'accès RH.", "FORBIDDEN");
  if (payroll && row.sens === "DEBIT") {
    // Garde-fou : un chèque déjà saisi dans l'onglet RH (même n°, même montant) ne doit pas être enregistré une seconde fois.
    const hrRows = await db.hrEntry.findMany({ where: { sens: "PAIEMENT", cheque: { not: "" } } });
    const entries: HrBankEntry[] = hrRows.map((entry) => ({ id: entry.id, legacyId: entry.legacyId, sens: entry.sens, mode: "CHEQUE", cheque: entry.cheque, montant: decimalToNumber(entry.montant), date: toIsoDate(entry.date) }));
    const hit = strongHrMatches([{ id: row.id, date: toIsoDate(row.date) ?? "", libelle: row.libelle, numero: row.numero, montant: decimalToNumber(row.montant), sens: row.sens }], entries).get(row.id);
    const existing = hrRows.find((entry) => entry.id === hit);
    if (existing) return fail(`Ce paiement est déjà enregistré dans l'onglet RH : ${existing.nature} ${existing.beneficiaire}, chèque ${existing.cheque}, ${formatDA(decimalToNumber(existing.montant))}. Relancez la revérification du relevé : la ligne sera classée « déjà enregistrée ».`, "CONFLICT");
  }
  if (payroll) {
    // Salaire, prime, frais de mission, CNAS, G50… : jamais dans le suivi des fournisseurs. L'écriture est créée dans l'onglet RH (confidentiel)
    // et la ligne du relevé y est rattachée (« déjà traité », lien « rh: »).
    const date = toIsoDate(row.date) ?? todayIso();
    const mode = bankTypeToMode(row.type);
    const recorded = await recordPayrollInHr(actor, {
      sens: row.sens,
      categorie: input.categorie,
      tiers: input.tiers,
      libelle: input.libelle || row.libelle,
      nature: input.nature,
      montant: decimalToNumber(row.montant),
      dateFacture: date,
      dateOperation: date,
      mode,
      cheque: row.type === "CHEQUE" ? row.numero : "",
      banque: "AGB",
    });
    if (!recorded.success) return recorded;
    const entry = await db.hrEntry.findUnique({ where: { id: recorded.data.id } });
    if (!entry) return fail("L'écriture RH est enregistrée, mais elle n'a pas pu être rattachée à la ligne du relevé.", "DATABASE");
    await db.bankStatementLine.update({ where: { id: row.id }, data: { status: "DEJA", invoiceRefs: [`rh:${entry.legacyId}`] } });
    await logAction(actor, "Relevé : paie enregistrée dans l'onglet RH", `${describeLine(row)} → ${input.tiers}`);
    return ok({ invoiceId: recorded.data.id });
  }
  try {
    const legacyId = `rv-${crypto.randomUUID()}`;
    const invoice = await db.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          legacyId,
          sens: row.sens,
          status: "REGLE",
          categorie: input.categorie,
          tiers: input.tiers,
          numero: input.numero,
          libelle: input.libelle || row.libelle,
          nature: input.nature || (row.sens === "DEBIT" ? "Charge" : "Production Assistance"),
          montant: row.montant,
          dateOperation: row.date,
          annee: row.date.getUTCFullYear(),
          mode: bankTypeToMode(row.type),
          cheque: row.type === "CHEQUE" ? row.numero : "",
          classe: row.sens === "CREDIT" ? 7 : 6,
          payroll,
          origine: "relevé bancaire",
          createdById: actor.id,
          updatedById: actor.id,
        },
      });
      await tx.bankStatementLine.update({ where: { id: row.id }, data: { status: "AJOUTE", invoiceRefs: [`${legacyId}:tout`] } });
      return created;
    });
    await logAction(actor, "Relevé : paiement ajouté au suivi", `${describeLine(row)} → ${input.tiers}`);
    return ok({ invoiceId: invoice.id });
  } catch (error) {
    console.error("[releve] création :", error);
    return fail("La facture n'a pas pu être créée.", "DATABASE");
  }
}

/**
 * Affecte un règlement CAAT à la succursale et au mois choisis : la ligne d'avance du mois est retrouvée (ou créée si elle n'existe pas encore),
 * puis la ligne du relevé lui est affectée comme pour toute autre facture.
 */
export async function assignToCaatAdvance(actor: AuthUser, input: AssignCaatInput): Promise<ActionResult<{ invoices: number }>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(input.lineId);
  if (!line.success) return line;
  if (line.data.sens !== "CREDIT") return fail("Seul un encaissement peut être affecté à une avance CAAT.", "VALIDATION");
  const advance = await ensureCaatAdvance(actor, input.period, input.succursale);
  if (!advance.success) return advance;
  const result = await assignLine(actor, { lineId: input.lineId, items: [{ invoiceId: advance.data.id, part: "tout", paid: advance.data.paid }] });
  if (result.success) await logAction(actor, "Relevé : règlement CAAT affecté", `${describeLine(line.data)} → CAAT ${input.succursale} ${input.period}`);
  return result;
}

/**
 * Affecte un virement global CAAT à plusieurs mois d'avance d'une même succursale.
 * Les avances manquantes sont créées. Une avance à 0 DA reçoit le montant indiqué pour son mois ; une seule avance à 0 DA peut s'en passer
 * (elle reçoit alors le reste du virement). Les avances déjà chiffrées sont réglées pour leur montant.
 */
export async function assignToCaatMonths(actor: AuthUser, input: AssignCaatMonthsInput): Promise<ActionResult<{ invoices: number }>> {
  const guard = guardEdit(actor);
  if (!guard.success) return guard;
  const line = await loadLine(input.lineId);
  if (!line.success) return line;
  if (line.data.sens !== "CREDIT") return fail("Seul un encaissement peut être affecté à une avance CAAT.", "VALIDATION");
  const prepared: Array<{ id: string; paid: boolean; montant: number; given: number | undefined }> = [];
  for (const month of input.months) {
    const advance = await ensureCaatAdvance(actor, month.period, input.succursale);
    if (!advance.success) return advance;
    const row = await db.invoice.findUnique({ where: { id: advance.data.id }, select: { montant: true } });
    prepared.push({ id: advance.data.id, paid: advance.data.paid, montant: decimalToNumber(row?.montant ?? null) ?? 0, given: month.montant });
  }
  const empty = prepared.filter((item) => !item.paid && item.montant === 0);
  if (empty.filter((item) => item.given === undefined).length > 1) return fail("Indiquez le montant de chaque mois dont l'avance est encore à 0 DA (un seul peut rester vide : il reçoit le reste).", "VALIDATION");
  const touched: string[] = [];
  try {
    for (const item of empty) {
      if (item.given === undefined || item.given <= 0) continue;
      await db.invoice.update({ where: { id: item.id }, data: { montant: item.given } });
      touched.push(item.id);
    }
    // Les avances chiffrées d'abord : l'avance restée vide reçoit ce qui reste du virement.
    const ordered = [...prepared].sort((a, b) => Number(empty.includes(a) && a.given === undefined) - Number(empty.includes(b) && b.given === undefined));
    const result = await assignLine(actor, { lineId: input.lineId, items: ordered.map((item) => ({ invoiceId: item.id, part: "tout" as const, paid: item.paid })) });
    if (!result.success) throw new Error(result.error);
    await logAction(actor, "Relevé : règlement CAAT affecté à plusieurs mois", `${describeLine(line.data)} → CAAT ${input.succursale} ${input.months.map((m) => m.period).join(", ")}`);
    return result;
  } catch (error) {
    for (const id of touched) await db.invoice.update({ where: { id }, data: { montant: 0 } }).catch(() => undefined);
    return fail(error instanceof Error ? error.message : "L'affectation a échoué.", "CONFLICT");
  }
}
