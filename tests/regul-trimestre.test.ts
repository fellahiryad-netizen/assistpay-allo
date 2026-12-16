import { describe, expect, it } from "vitest";
import { regulQuarter } from "@/features/partners/services/advance-table";

describe("trimestre d'une régularisation", () => {
  it("lit le trimestre dans le libellé", () => {
    expect(regulQuarter("Régul Trimestre 3 2026 : Juillet, Août, Septembre succursale Alger II")).toBe(3);
    expect(regulQuarter("Régularisation T1 2026 Oran")).toBe(1);
    expect(regulQuarter("Régul trimestre 2 2026")).toBe(2);
  });
  it("renvoie null sans trimestre", () => {
    expect(regulQuarter("Régularisation des polices passives – Direction CAAR (juin 2026)")).toBeNull();
    expect(regulQuarter("Honoraire Assistance Routière Octobre 2026")).toBeNull();
  });
});
