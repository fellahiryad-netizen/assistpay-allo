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

describe("Règlement global à un fournisseur (sortie du relevé)", () => {
  const cheque = { id: "d1", numero: "7228931", montant: 500000, invoiceIds: ["a", "b"], mode: "cheque" as const, sens: "DEBIT" as const };
  const wire = { id: "d2", numero: "REF-1", montant: 250000, invoiceIds: ["c", "d"], mode: "virement" as const, sens: "DEBIT" as const };
  const credit = { id: "c1", numero: "7992843", montant: 500000, invoiceIds: ["x"] };

  it("reconnaît le chèque débité (même numéro et même montant)", () => {
    expect(remiseForLine({ sens: "DEBIT", montant: 500000, numero: "7228931", libelle: "CHEQUE" }, [cheque, wire, credit])?.id).toBe("d1");
    expect(remiseForLine({ sens: "DEBIT", montant: 499000, numero: "7228931", libelle: "" }, [cheque])).toBeNull();
    expect(remiseForLine({ sens: "DEBIT", montant: 500000, numero: "1111111", libelle: "" }, [cheque])).toBeNull();
  });

  it("reconnaît le virement global par son montant, seulement s'il est unique", () => {
    expect(remiseForLine({ sens: "DEBIT", montant: 250000, numero: "", libelle: "VIREMENT" }, [cheque, wire])?.id).toBe("d2");
    expect(remiseForLine({ sens: "DEBIT", montant: 250000, numero: "", libelle: "" }, [wire, { ...wire, id: "d3" }])).toBeNull();
  });

  it("ne mélange pas encaissements et règlements fournisseurs", () => {
    expect(remiseForLine({ sens: "CREDIT", montant: 500000, numero: "7228931", libelle: "" }, [cheque])).toBeNull();
    expect(remiseForLine({ sens: "DEBIT", montant: 500000, numero: "7992843", libelle: "" }, [credit])).toBeNull();
  });
});
