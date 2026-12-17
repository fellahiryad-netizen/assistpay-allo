import { describe, expect, it } from "vitest";
import { annexeTotals, dossierKey, parsePassifSheet, splitAlreadyBilled } from "@/features/billing/lib/passif-annexe";
import type { SheetCell } from "@/lib/spreadsheet";

const HEADER: SheetCell[] = ["N°", "N° dossier", "Date d'ouverture", "N° police", "Agence", "Succursale", "Immatriculation", "Assuré", "Véhicule", "Nature", "Wilaya survenance", "Commune survenance", "Wilaya destination", "Commune destination", "Prestation", "KM", "Montant HT (DA)"];
const row = (n: number, dos: string, ht: number): SheetCell[] => [n, dos, new Date(Date.UTC(2026, 6, 21)), "1100001842", "73702", "ANNABA 300", "024056 114 23", "bousaha", "SEAT", "panne", "ANNABA", "ANNABA", "ANNABA", "EL HADJAR", "Remorquage leger", 20, ht];

describe("lecture du détail de refacturation des passifs", () => {
  const sheet: SheetCell[][] = [
    [],
    ["Annexe à la facture N° CAAR26-00100 — Détail des prestations refacturées à la CAAR"],
    ["Période du 29/06/2026 au 21/09/2026"],
    HEADER,
    row(1, "A136018", 2800.4),
    row(2, "A141814", 13772),
    row(3, "A141814", 13772),
    ["", "", null],
    ["TOTAL", 16572.4],
  ];
  it("lit les dossiers, le total, la période et le n° de facture", () => {
    const result = parsePassifSheet(sheet);
    expect(result.dossiers.map((item) => item.dos)).toEqual(["A136018", "A141814"]);
    expect(result.dossiers[0]).toMatchObject({ dt: "2026-07-21", km: 20, ht: 2800.4, succ: "ANNABA 300" });
    expect(result.fileTotal).toBe(16572.4);
    expect(result.facture).toBe("CAAR26-00100");
    expect(result.periode).toContain("29/06/2026");
  });
  it("signale un dossier répété dans le fichier", () => {
    expect(parsePassifSheet(sheet).warnings.some((text) => text.includes("A141814"))).toBe(true);
  });
  it("refuse un fichier sans les colonnes attendues", () => {
    expect(parsePassifSheet([["a", "b"]]).dossiers).toEqual([]);
    expect(parsePassifSheet([["a", "b"]]).warnings).toHaveLength(1);
  });
  it("calcule nombre et total", () => {
    expect(annexeTotals(parsePassifSheet(sheet).dossiers)).toEqual({ nb: 2, ht: 16572.4 });
  });
});

describe("dossiers déjà refacturés", () => {
  it("écarte les dossiers déjà portés par une autre facture, sans tenir compte de la casse ni des espaces", () => {
    const result = parsePassifSheet([HEADER, row(1, "A136018", 100), row(2, "A200000", 200)]);
    const billed = new Map([[dossierKey("a 136018"), "CAAR26-00100"]]);
    const { fresh, already } = splitAlreadyBilled(result.dossiers, billed);
    expect(fresh.map((item) => item.dos)).toEqual(["A200000"]);
    expect(already).toEqual([{ dos: "A136018", facture: "CAAR26-00100" }]);
  });
});
