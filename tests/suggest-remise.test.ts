import { describe, expect, it } from "vitest";
import { suggestInvoiceSets, type SuggestCandidate } from "@/features/cheques/lib/suggest-remise";

const inv = (id: string, montant: number, dateFacture = "2026-10-01"): SuggestCandidate => ({ id, montant, dateFacture });

describe("rapprochement intelligent d'un virement global", () => {
  it("retrouve la combinaison exacte parmi des factures en attente", () => {
    const list = [inv("a", 11101511.79), inv("b", 825782.65), inv("c", 254367.03), inv("d", 9763418.4), inv("e", 79283.75), inv("f", 168623)];
    const result = suggestInvoiceSets(11101511.79 + 825782.65 + 79283.75, list);
    expect(result[0]?.exact).toBe(true);
    expect([...(result[0]?.ids ?? [])].sort()).toEqual(["a", "b", "e"]);
    expect(result[0]?.gap).toBe(0);
  });
  it("accepte un centime d'écart (arrondi de la banque)", () => {
    const list = [inv("a", 11035.5), inv("b", 46815.21), inv("c", 9513), inv("d", 10504.99), inv("e", 41652.98), inv("x", 777)];
    const result = suggestInvoiceSets(119521.67, list);
    expect(result[0]?.exact).toBe(true);
    expect([...(result[0]?.ids ?? [])].sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(result[0]?.gap).toBeCloseTo(-0.01, 5);
  });
  it("propose à défaut une combinaison approchée, marquée à vérifier", () => {
    const result = suggestInvoiceSets(1000, [inv("a", 600), inv("b", 397)]);
    expect(result[0]?.exact).toBe(false);
    expect(result[0]?.gap).toBe(3);
  });
  it("ne propose rien si aucune combinaison ne convient", () => {
    expect(suggestInvoiceSets(5000, [inv("a", 600), inv("b", 397)])).toEqual([]);
    expect(suggestInvoiceSets(0, [inv("a", 600)])).toEqual([]);
  });
  it("préfère les factures les plus anciennes quand plusieurs combinaisons existent", () => {
    const list = [inv("vieux", 500, "2026-08-01"), inv("recent", 500, "2026-12-01"), inv("b", 500, "2026-08-02")];
    const result = suggestInvoiceSets(1000, list);
    expect([...(result[0]?.ids ?? [])].sort()).toEqual(["b", "vieux"]);
  });
  it("tient sur beaucoup de factures", () => {
    const list = Array.from({ length: 60 }, (_, index) => inv(`i${index}`, 1000 + index * 37.13, `2026-0${1 + (index % 9)}-01`));
    const start = Date.now();
    suggestInvoiceSets(1000 + 1000 + 37.13, list);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

import { matchTransferLines, parseAmounts } from "@/features/cheques/lib/suggest-remise";

describe("détail du payeur", () => {
  it("lit des montants collés depuis le PDF ou Excel", () => {
    expect(parseAmounts("11 101 511,79\n825 782,65 DZD\n119521.67 ; texte\n")).toEqual([11101511.79, 825782.65, 119521.67]);
  });
  it("rapproche chaque virement d'une facture ou d'un groupe, sans réutiliser une facture", () => {
    const list = [inv("g1", 1542311.9), inv("g2", 1052743.96), inv("t1", 29305.5), inv("t2", 51615.43), inv("t3", 25141.13), inv("t4", 8498), inv("t5", 217979.62), inv("z", 999)];
    const result = matchTransferLines([1542311.9, 332539.68, 1052743.96, 12345], list);
    expect(result[0]).toEqual({ montant: 1542311.9, ids: ["g1"], found: true });
    expect([...(result[1]?.ids ?? [])].sort()).toEqual(["t1", "t2", "t3", "t4", "t5"]);
    expect(result[2]?.ids).toEqual(["g2"]);
    expect(result[3]).toEqual({ montant: 12345, ids: [], found: false });
  });
  it("prend la plus ancienne quand deux factures ont le même montant", () => {
    const list = [inv("recent", 168623, "2026-12-01"), inv("ancien", 168623, "2026-01-01")];
    expect(matchTransferLines([168623], list)[0]?.ids).toEqual(["ancien"]);
  });
});

import { guessClient } from "@/features/cheques/lib/suggest-remise";

describe("client probable d'un détail de virements", () => {
  it("choisit le client dont le plus de factures ont l'un des montants", () => {
    const list = [{ tiers: "GAM ASSURANCE", montant: 825782.65 }, { tiers: "GAM ASSURANCE", montant: 254367.03 }, { tiers: "CAAT", montant: 254367.03 }, { tiers: "TRUST", montant: 10 }];
    expect(guessClient([825782.65, 254367.03], list)).toBe("GAM ASSURANCE");
    expect(guessClient([1], list)).toBeNull();
  });
});
