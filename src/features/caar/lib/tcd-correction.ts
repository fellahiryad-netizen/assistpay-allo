import { DEFAULT_RATES } from "@/features/caar/services/caar-engine";
import { round2 } from "@/utils/amounts";

/** Ligne du tableau croisé (TCD) d'une production : code agence, nombre de polices, prime nette. */
export type TcdLine = [string, number, number];

/** Qui a corrigé le TCD, quand, et pourquoi. */
export interface TcdCorrectionMeta {
  le: string;
  nom: string;
  par: string;
  motif: string;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Lit le TCD enregistré dans la production (liste de [agence, nombre de polices, prime]). */
export function readTcd(payload: Record<string, unknown>): TcdLine[] {
  return (Array.isArray(payload.tcd) ? payload.tcd : []).flatMap((entry): TcdLine[] => (Array.isArray(entry) ? [[String(entry[0] ?? ""), num(entry[1]), num(entry[2])]] : []));
}

/**
 * Totaux d'une production à partir de son TCD : prime nette, part ALLO, avance 90 %, TVA et TTC, avec les taux enregistrés
 * dans la production (ou les taux par défaut) et les mêmes arrondis que le contrôle du fichier.
 */
export function totalsFromTcd(tcd: readonly TcdLine[], rates: { allo: number; av: number; tva: number }): { n: number; prime: number; allo: number; av: number; tva: number; ttc: number } {
  const prime = round2(tcd.reduce((sum, line) => sum + line[2], 0));
  const allo = round2(prime * rates.allo);
  const av = round2(allo * rates.av);
  const tva = round2(av * rates.tva);
  return { n: tcd.reduce((sum, line) => sum + line[1], 0), prime, allo, av, tva, ttc: round2(av + tva) };
}

/**
 * Applique à une production les lignes corrigées de sa facture : le TCD, les totaux et le total de contrôle suivent, et la correction
 * (avant / après, auteur, motif) est ajoutée à l'historique de la production. Le nombre de polices d'une agence est conservé ;
 * une agence ajoutée à la main a 0 police. Renvoie null si rien n'a changé.
 */
export function applyTcdCorrection(payload: Record<string, unknown>, rows: ReadonlyArray<{ ag: string; prime: number }>, meta: TcdCorrectionMeta): Record<string, unknown> | null {
  const before = readTcd(payload);
  const counts = new Map<string, number>();
  for (const line of before) if (!counts.has(line[0])) counts.set(line[0], line[1]);
  const after: TcdLine[] = rows.filter((row) => row.ag.trim() || row.prime).map((row) => [row.ag.trim(), counts.get(row.ag.trim()) ?? 0, round2(row.prime)]);
  const same = after.length === before.length && after.every((line, index) => line[0] === before[index]?.[0] && line[1] === before[index]?.[1] && line[2] === before[index]?.[2]);
  if (same) return null;
  const rates = obj(payload.rates);
  const used = { allo: num(rates.allo) || DEFAULT_RATES.allo, av: num(rates.av) || DEFAULT_RATES.av, tva: num(rates.tva) || DEFAULT_RATES.tva };
  const tot = totalsFromTcd(after, used);
  const checks = (Array.isArray(payload.checks) ? payload.checks : []).map((check) => ({ ...obj(check), ours: tot.prime }));
  const history = Array.isArray(payload.history) ? payload.history : [];
  return {
    ...payload,
    tcd: after,
    tot,
    checks,
    tcdCorrige: { le: meta.le, nom: meta.nom, motif: meta.motif },
    history: [...history, { type: "tcd", le: meta.le, nom: meta.nom, par: meta.par, motif: meta.motif, tot: payload.tot, tcd: before, apres: tot }].slice(-30),
  };
}
