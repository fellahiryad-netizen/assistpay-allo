import { describe, expect, it } from "vitest";
import { remiseForLine, virementBalanced, virementForLine, type RemiseLite } from "@/features/cheques/lib/cheques-remise";

const gam: RemiseLite = {
  id: "cr-1",
  numero: "Virement GAM",
  montant: 1000.5,
  invoiceIds: ["a", "b", "c"],
  mode: "virement",
  lignes: [
    { montant: 600, invoiceIds: ["a"] },
    { montant: 400.5, invoiceIds: ["b", "c"] },
  ],
};
const line = (montant: number, sens = "CREDIT"): { sens: string; montant: number; numero: string; libelle: string } => ({ sens, montant, numero: "", libelle: "Virement /o :GAM" });

describe("virement global à recevoir", () => {
  it("reconnaît le global sur le relevé", () => {
    expect(remiseForLine(line(1000.5), [gam])?.invoiceIds).toEqual(["a", "b", "c"]);
  });
  it("reconnaît chacun des virements du découpage", () => {
    expect(remiseForLine(line(600), [gam])?.invoiceIds).toEqual(["a"]);
    expect(remiseForLine(line(400.5), [gam])?.invoiceIds).toEqual(["b", "c"]);
  });
  it("ne reconnaît ni un débit ni un autre montant", () => {
    expect(remiseForLine(line(600, "DEBIT"), [gam])).toBeNull();
    expect(remiseForLine(line(777), [gam])).toBeNull();
  });
  it("ne choisit pas quand deux virements attendus ont le même montant pour des factures différentes", () => {
    const other: RemiseLite = { ...gam, id: "cr-2", invoiceIds: ["x"], lignes: undefined, montant: 600 };
    expect(virementForLine(600, [gam, other])).toBeNull();
  });
  it("accepte 2 centimes d'écart sur le global", () => {
    expect(virementBalanced(119521.67, [119521.68])).toBe(true);
    expect(virementBalanced(119521.67, [119521.7])).toBe(false);
  });
});
