import { describe, expect, it } from "vitest";
import { analyseCaarWorkbook, DEFAULT_BAREME } from "@/features/caar/services/caar-engine";

describe("colonne SORT : payées et impayées", () => {
  const header = ["UNITE", "AGENCE", "RAISSON SOCIAL ", "POLICE ", "TYPE", "DATE EFFET ", "DATE ECHEANCE", "IMMATRICULATION ", "LIBEGARA", "SORT", "PRIME NETT", "ASSUREUR 47%", "PART_ASSUREUR_90", "PART_ASSUREUR_10"];
  const row = (police: string, sort: string, prime: number) => [300, 301, "A", police, "COMPTANT", "2026-09-01", "2027-08-31", "111-16-16", "Formule 1", sort, prime, 0, 0, 0];
  const result = analyseCaarWorkbook([{ name: "Sheet 1", rows: [header, row("P1", "PAYEE", 2400), row("P2", "IMPAYEE", 2400), row("P3", "PAYEE", 2400)] }], "UNI30O_annaba_09_2026.xlsx", DEFAULT_BAREME, 2026);
  it("exclut les impayées du total et les signale", () => {
    expect(result?.totals.prime).toBe(4800);
    expect(result?.totals.n).toBe(2);
    expect(result?.stats.kinds.IMPAYE).toBe(1);
    expect(result?.records.find((r) => r.police === "P2")?.include).toBe(false);
  });
  it("garde le calcul 47 % puis 90 % sur les seules payées", () => {
    expect(result?.totals.allo).toBe(2256);
    expect(result?.totals.av).toBe(2030.4);
  });
});

import { findAgence, reseauSucc, RESEAU_CAAR } from "@/features/caar/data/reseau";

describe("réseau CAAR", () => {
  it("retrouve la succursale d'une agence, avec ou sans tiret", () => {
    expect(RESEAU_CAAR.length).toBe(166);
    expect(findAgence(301)?.succ).toBe("ANNABA");
    expect(findAgence("206-1")?.succ).toBe(findAgence("2061")?.succ);
    expect(findAgence("999999")).toBeUndefined();
    expect(reseauSucc("Bouzareah")).toBe("BOUZAREAH");
  });
  const header = ["AGENCE", "POLICE", "RAISSON SOCIAL", "IMMATRICULATION", "DATE EFFET", "DATE ECHEANCE", "LIBEGARA", "SORT", "PRIME NETT"];
  const row = (agence: number, police: string) => [agence, police, "A", "111-16-16", "2026-09-01", "2027-08-31", "Formule 1", "PAYEE", 2400];
  const sheet = { name: "S", rows: [header, row(301, "P1"), row(401, "P2"), row(99999, "P3")] };
  it("signale l'agence d'une autre succursale et le code absent du réseau, sans toucher aux totaux", () => {
    const result = analyseCaarWorkbook([sheet], "caar_sept_annaba.xlsx", DEFAULT_BAREME, 2026, "Annaba");
    expect(result?.stats.kinds.AG_AUTRE_SUCC).toBe(1);
    expect(result?.stats.kinds.AG_INCONNUE).toBe(1);
    expect(result?.totals.prime).toBe(7200);
    expect(result?.message).toMatch(/autre succursale/);
  });
});

import { makeFinder, type ReseauAgence } from "@/features/caar/data/reseau";

describe("agences ajoutées à la main", () => {
  const ajout: ReseauAgence = { code: "3132", succ: "ANNABA", type: "AGD", directeur: "", adresse: "", wilaya: "" };
  it("sont reconnues par le contrôle et ne sont plus signalées", () => {
    expect(makeFinder([])("3132")).toBeUndefined();
    expect(makeFinder([ajout])("3132")?.succ).toBe("ANNABA");
    const header = ["AGENCE", "POLICE", "RAISSON SOCIAL", "IMMATRICULATION", "DATE EFFET", "DATE ECHEANCE", "LIBEGARA", "PRIME NETT"];
    const sheet = { name: "S", rows: [header, [3132, "P1", "A", "111-16-16", "2026-09-01", "2027-08-31", "Formule 1", 2400]] };
    expect(analyseCaarWorkbook([sheet], "caar_annaba.xlsx", DEFAULT_BAREME, 2026, "Annaba")?.stats.kinds.AG_INCONNUE).toBe(1);
    expect(analyseCaarWorkbook([sheet], "caar_annaba.xlsx", DEFAULT_BAREME, 2026, "Annaba", [ajout])?.stats.kinds.AG_INCONNUE).toBeUndefined();
  });
});

describe("colonne « Prime impayée »", () => {
  const header = ["AGENCE", "POLICE", "RAISSON SOCIAL", "IMMATRICULATION", "DATE EFFET", "DATE ECHEANCE", "LIBEGARA", "PRIME NETT", "PRIME IMPAYEE"];
  const row = (police: string, impaye: string | number) => [301, police, "A", "111-16-16", "2026-09-01", "2027-08-31", "Formule 1", 2400, impaye];
  const result = analyseCaarWorkbook([{ name: "S", rows: [header, row("P1", ""), row("P2", 2400), row("P3", "0"), row("P4", "IMPAYEE"), row("P5", "NON")] }], "caar_sept_annaba.xlsx", DEFAULT_BAREME, 2026);
  it("écarte et signale les polices dont la prime impayée est renseignée", () => {
    expect(result?.stats.kinds.IMPAYE).toBe(2);
    expect(result?.records.filter((r) => !r.include).map((r) => r.police)).toEqual(["P2", "P4"]);
    expect(result?.totals.prime).toBe(7200);
    expect(result?.impayees).toMatchObject({ n: 2, prime: 4800 });
  });
  it("ne prend pas la colonne impayée pour la prime nette", () => {
    expect(result?.records.find((r) => r.police === "P1")?.prime).toBe(2400);
  });
});

describe("part 47 % / 90 % à zéro dans le fichier partagé", () => {
  const header = ["AGENCE", "POLICE", "RAISSON SOCIAL", "IMMATRICULATION", "DATE EFFET", "DATE ECHEANCE", "LIBEGARA", "PRIME NETT", "ASSUREUR 47%", "PART_ASSUREUR_90", "PART_ASSUREUR_10"];
  const row = (police: string, p47: number, p90: number) => [301, police, "A", "111-16-16", "2026-09-01", "2027-08-31", "Formule 1", 2400, p47, p90, 0];
  const result = analyseCaarWorkbook([{ name: "S", rows: [header, row("P1", 1128, 1015.2), row("P2", 0, 0), row("P3", 1128, 0)] }], "caar_sept_annaba.xlsx", DEFAULT_BAREME, 2026);
  it("signale les polices dont la part ALLO ou l'avance est à 0, sans changer les totaux", () => {
    expect(result?.stats.kinds.PART_ZERO).toBe(2);
    expect(result?.records.filter((r) => r.flags.includes("PART_ZERO")).map((r) => r.police)).toEqual(["P2", "P3"]);
    expect(result?.totals.n).toBe(3);
    expect(result?.totals.prime).toBe(7200);
  });
});
