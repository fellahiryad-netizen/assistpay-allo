import { describe, expect, it } from "vitest";
import { lotLabel, lotsForPayment, type LotLine } from "@/features/transfers/lib/lot-match";

const line = (lotId: string, ref: string, name: string, amount: number): LotLine => ({ lotId, ref, name, amount });

describe("lot de virement d'un paiement", () => {
  it("préfère le virement du montant exact au fractionnement", () => {
    const lines = [line("a", "LOT A", "SARL SOS GLASS", 1000), line("b", "LOT B", "SARL SOS GLASS", 500), line("c", "LOT C", "SARL SOS GLASS", 500)];
    expect(lotLabel(lotsForPayment("SARL SOS GLASS", 1000, lines))).toBe("LOT A");
  });
  it("n'invente pas un fractionnement incomplet", () => {
    const lines = [line("a", "LOT A", "SARL SOS GLASS", 500), line("b", "LOT B", "SARL SOS GLASS", 500)];
    expect(lotsForPayment("SARL SOS GLASS", 2000, lines)).toEqual([]);
  });
});
