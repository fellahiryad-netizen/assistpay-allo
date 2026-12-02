import { describe, expect, it } from "vitest";
import { caarCtrlRows } from "@/features/caar-controles/services/caar-ctrl";
import { compterCaarParAgence, croiserCaarPolices, fusionnerCaarFichier, lireCaarFichier, type CaarFichier, type CaarFichierRow } from "@/features/caar-controles/services/caar-polices";
import type { CaarBaseRow, CaarRegulIndex, CaarRegulSaved } from "@/features/caar-regul/services/caar-regul-engine";

const baseRow = (ym: number, ag: string, pb: string, immat: string, allo: number, primeF = allo * 2): CaarBaseRow => [ym, ag, "ASSURE", pb, "2026-05-01", immat, 0, 1, primeF, primeF, allo, 0];
const fichier = (ym: number, rows: CaarFichierRow[], name = "mai.xlsx"): CaarFichier => ({ succ: "ORAN", ym, maj: "", fichiers: [name], formules: ["F1"], rows });
const row = (ag: string, pb: string, immat: string, allo: number, flag: 0 | 1 | 2 = 0): CaarFichierRow => [ag, pb, immat, 0, allo, flag, 0];

describe("croiserCaarPolices", () => {
  it("laisse les polices présentes et classe les absentes", () => {
    const base = [baseRow(202605, "101", "P1", "123456", 100), baseRow(202605, "101", "P2", "222222", 50), baseRow(202605, "101", "P3", "333333", 70)];
    const res = croiserCaarPolices("ORAN", base, ["F1"], [fichier(202605, [row("101", "P1", "123456", 100)])], null);
    expect(res.absentes.map((x) => x.police).sort()).toEqual(["P2", "P3"]);
    expect(res.absentes.every((x) => x.statut === "INTROUVABLE")).toBe(true);
  });

  it("marque annulée une police absente avec annulation dans le fichier, et la liste dans les annulées", () => {
    const base = [baseRow(202605, "101", "P2", "222222", 50)];
    const res = croiserCaarPolices("ORAN", base, ["F1"], [fichier(202605, [row("101", "P2", "222222", -50, 1), row("101", "P9", "999999", 10)])], null);
    expect(res.absentes[0]?.statut).toBe("ANNULEE");
    expect(res.annulees).toHaveLength(1);
  });

  it("reporte une police réapparue dans la régularisation d'un mois suivant", () => {
    const base = [baseRow(202605, "101", "P2", "222222", 50)];
    const res = croiserCaarPolices("ORAN", base, ["F1"], [fichier(202605, [row("101", "P1", "111111", 10)]), fichier(202606, [row("101", "P2", "222222", 50)], "juin.xlsx")], null);
    expect(res.absentes[0]?.statut).toBe("REPORTEE");
    expect(res.absentes[0]?.reapparition).toEqual([202606]);
  });

  it("lit les sinistres avec la clé police | immatriculation et compte par agence", () => {
    const base = [baseRow(202605, "101", "P2", "222222", 50)];
    const res = croiserCaarPolices("ORAN", base, ["F1"], [fichier(202605, [row("101", "P1", "111111", 10)])], new Set(["P2|222222"]));
    expect(res.absentes[0]?.sinistre).toBe(true);
    expect(res.sinistrees).toHaveLength(1);
    expect(compterCaarParAgence(res)[0]?.introuvables).toBe(1);
  });
});

describe("fusionnerCaarFichier", () => {
  it("remplace un fichier rechargé et garde les autres", () => {
    const a: CaarFichier = { succ: "ORAN", ym: 202605, maj: "", fichiers: ["a.xlsx", "b.xlsx"], formules: ["F1"], rows: [["1", "P1", "AAAA11", 0, 10, 0, 0], ["1", "P2", "BBBB22", 0, 20, 0, 1]] };
    const inc: CaarFichier = { succ: "ORAN", ym: 202605, maj: "", fichiers: ["a.xlsx"], formules: ["F2"], rows: [["1", "P3", "CCCC33", 0, 30, 0, 0]] };
    const { fichier: f, conserves } = fusionnerCaarFichier(a, inc, false);
    expect(conserves).toEqual(["b.xlsx"]);
    expect(f.rows.map((r) => r[1]).sort()).toEqual(["P2", "P3"]);
    expect(lireCaarFichier(JSON.parse(JSON.stringify(f)))).not.toBeNull();
  });
  it("refuse une forme inconnue", () => {
    expect(lireCaarFichier({ succ: "ORAN" })).toBeNull();
  });
});

describe("caarCtrlRows", () => {
  const idx = { mois: { ORAN: { "2026-05": { n: 1, nIncl: 1, allo: 100000, p90: 90000 } } }, forms: [], factures: {}, lignes: {}, maj: "", source: "" } as unknown as CaarRegulIndex;
  const saved = (o: Partial<CaarRegulSaved>): Record<string, CaarRegulSaved> => ({ k: { succ: "ORAN", ym: 202605, annee: 2026, mois: 5, total: 100000, avance: 90000, regule: 100000, ecart: 10000, tva: 1900, pa: 11900, fact: "F1", top: "", fichiers: [], maj: "", ...o } });
  it("signale une régularisation conforme comme telle", () => {
    expect(caarCtrlRows(idx, saved({}))[0]?.fl).toEqual([]);
  });
  it("signale production absente, arithmétique et facture manquante", () => {
    const fl = caarCtrlRows(idx, saved({ regule: 60000, ecart: 10000, fact: "" }))[0]?.fl.join("|") ?? "";
    expect(fl).toContain("production absente");
    expect(fl).toContain("arithmétique");
    expect(fl).toContain("facture d'avance");
  });
});
