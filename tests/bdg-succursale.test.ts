import { describe, expect, it } from "vitest";
import { detectSuccursale } from "@/features/bdg/lib/succursale";

describe("succursale lue dans le nom du fichier", () => {
  it("reconnaît les succursales sans confondre Alger I, II et III", () => {
    expect(detectSuccursale("ALGER I.xlsx")).toBe("ALGER I");
    expect(detectSuccursale("ALGER II.xlsx")).toBe("ALGER II");
    expect(detectSuccursale("BDG_ALGER III_NOVEMBRE 2026.xlsx")).toBe("ALGER III");
    expect(detectSuccursale("factures oran novembre.xlsx")).toBe("ORAN");
    expect(detectSuccursale("Sétif.xlsm")).toBe("SETIF");
  });
  it("renvoie null quand le nom ne dit rien", () => {
    expect(detectSuccursale("factures_bdg_caat.xlsx")).toBeNull();
    expect(detectSuccursale("ALGER.xlsx")).toBeNull();
  });
});
