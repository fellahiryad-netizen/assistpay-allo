import { describe, expect, it } from "vitest";
import { ribActionSchema, ribSaveSchema } from "@/features/transfers/schemas";

describe("motif de correction d'un RIB", () => {
  it("accepte une saisie avec motif et le nettoie", () => {
    const parsed = ribSaveSchema.parse({ rib: "00300904021105300063", noms: ["TEST"], types: ["A"], motif: "  RIB erroné  " });
    expect(parsed.motif).toBe("RIB erroné");
  });
  it("garde le motif facultatif au niveau du schéma (le service l'exige pour un non-administrateur)", () => {
    expect(ribSaveSchema.parse({ rib: "00300904021105300063", noms: ["TEST"], types: ["A"] }).motif).toBeUndefined();
  });
  it("accepte un motif de refus", () => {
    expect(ribActionSchema.parse({ id: "x", action: "refuser", motif: "doublon" }).motif).toBe("doublon");
  });
});
