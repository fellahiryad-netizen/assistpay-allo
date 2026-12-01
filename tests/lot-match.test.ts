import { describe, expect, it } from "vitest";
import { creditLines, lotLabel, lotsForPayment, type LotLite } from "@/features/transfers/lib/lot-match";

const debit = [1, "032", "00001", "2737851208", "90", "EURL ALLO", "ASSISTANCE", "ALGER", 100, "D", 0, 0];
const credit = (name: string, amount: number): unknown[] => [2, "021", "00027", "1130067228", "25", name, "", "ALGER", amount, "C", 0, 0];
const lots: LotLite[] = [
  { id: "1", ref: "BDG 1", status: "valide", lines: [debit, credit("SARL SOS GLASS", 828418.5), credit("HAMMOUDI", 730900)] },
  { id: "2", ref: "BDG 2", status: "valide", lines: [debit, credit("SARL SOS GLASS", 828418.5)] },
  { id: "3", ref: "BDG 3", status: "valide", lines: [debit, credit("SARL SOS GLASS", 828418.5)] },
  { id: "4", ref: "BDG 4", status: "valide", lines: [debit, credit("SARL SOS GLASS", 828418.5)] },
  { id: "5", ref: "REJETE", status: "rejete", lines: [debit, credit("SARL SOS GLASS", 1000)] },
];

describe("lots de virements", () => {
  it("ne garde que les crédits des lots validés", () => {
    expect(creditLines(lots)).toHaveLength(5);
  });
  it("retrouve un paiement en quatre fractions égales", () => {
    const found = lotsForPayment("SARL SOS GLASS", 3313674, creditLines(lots));
    expect(lotLabel(found)).toBe("BDG 1 + BDG 2 + BDG 3 + BDG 4");
  });
  it("retrouve un virement du montant exact", () => {
    expect(lotLabel(lotsForPayment("HAMMOUDI SOUFYANE", 730900, creditLines(lots)))).toBe("BDG 1");
  });
  it("ne devine rien quand rien ne colle", () => {
    expect(lotsForPayment("SARL SOS GLASS", 1234567, creditLines(lots))).toEqual([]);
  });
});
