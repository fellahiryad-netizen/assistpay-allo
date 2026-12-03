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
