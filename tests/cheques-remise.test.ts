import { describe, expect, it } from "vitest";
import { chequeNumberKey, remiseBalanced, remiseForLine, remiseGap } from "@/features/cheques/lib/cheques-remise";

const remise = { id: "r1", numero: "7992843", montant: 12641131.05, invoiceIds: ["a", "b", "c", "d"] };

describe("chèque en remise", () => {
  it("compare les numéros sur les 7 derniers chiffres", () => {
    expect(chequeNumberKey("N° 0007992843")).toBe("7992843");
    expect(chequeNumberKey("123")).toBe("");
  });
  it("vérifie que la somme des factures égale le global", () => {
    const parts = [9486444.13, 1560865.62, 68335.75, 1525485.55];
    expect(remiseBalanced(12641131.05, parts)).toBe(true);
    expect(remiseGap(12641131.05, parts.slice(0, 3))).toBe(1525485.55);
    expect(remiseBalanced(12641131.05, parts.slice(0, 3))).toBe(false);
  });
  it("reconnaît la ligne de crédit du relevé par le numéro et le montant", () => {
    const line = { sens: "CREDIT", montant: 12641131.05, numero: "", libelle: "REMISE CHQ 7992843 BADR" };
    expect(remiseForLine(line, [remise])?.id).toBe("r1");
  });
  it("ne rapproche pas sur le montant seul, ni un débit, ni un autre montant", () => {
    expect(remiseForLine({ sens: "CREDIT", montant: 12641131.05, numero: "", libelle: "VIREMENT GAM" }, [remise])).toBeNull();
    expect(remiseForLine({ sens: "DEBIT", montant: 12641131.05, numero: "7992843", libelle: "" }, [remise])).toBeNull();
    expect(remiseForLine({ sens: "CREDIT", montant: 12000000, numero: "7992843", libelle: "" }, [remise])).toBeNull();
  });
});
