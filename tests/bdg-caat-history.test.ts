import { describe, expect, it } from "vitest";
import { buildCaatMonthSheets } from "@/features/bdg/services/caat-history-export";
import type { BillingDraft } from "@/features/billing/types";

const draft = (succ: string, num: string, num2: string): BillingDraft =>
  ({
    preset: "c_bdg", client: "CAAT", succ, num, num2, per: "2026-11", perTxt: "NOVEMBRE 2026", bdgType: "pair", date: "2026-12-14", cli: { nom: "CAAT" }, details: {},
    rows: [{ ag: "AGA A", nb: "4", mt: "152 350,00" }, { ag: "AGA B", nb: "2", mt: "48 400,00" }],
  }) as unknown as BillingDraft;

describe("Excel BDG CAAT du mois", () => {
  it("fait un récapitulatif puis une feuille par succursale, avec les totaux du calcul de facture", () => {
    const sheets = buildCaatMonthSheets([draft("Alger I", "CAAT 26-000181BDG", "CAAT 26-000182BDG"), draft("Oran", "CAAT 26-000183BDG", "CAAT 26-000184BDG")]);
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Récapitulatif", "Alger I", "Oran"]);
    const recap = sheets[0]?.rows ?? [];
    expect(recap).toHaveLength(4);
    expect(recap[1]?.[0]).toBe("Alger I");
    expect(recap[1]?.[3]).toBe(6);
    expect(recap[1]?.[4]).toBe(200750);
    expect(recap[1]?.[7]).toBe(4800);
    expect(recap[3]?.[4]).toBe(401500);
  });
});
