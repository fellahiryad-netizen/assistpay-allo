import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBankTransferList } from "@/features/cheques/lib/bank-transfer-list";

const layout = readFileSync(new URL("./fixtures-bank.txt", import.meta.url), "utf8");

describe("liste des transactions d'un virement groupé", () => {
  it("lit le payeur, la date, la référence, le total et les 10 montants", () => {
    const result = parseBankTransferList(layout);
    expect(result?.payeur).toBe("GAM SPA");
    expect(result?.date).toBe("2026-12-15");
    expect(result?.reference).toBe("honoraires");
    expect(result?.total).toBe(15498513.39);
    expect(result?.count).toBe(10);
    expect(result?.montants).toEqual([11101511.79, 825782.65, 254367.03, 119521.67, 332539.68, 89169.87, 79283.75, 1542311.9, 1052743.96, 101281.09]);
    expect(result?.warnings).toEqual([]);
  });
  it("signale un total qui ne correspond pas", () => {
    const broken = layout.replace("15 498 513,39 DZD", "15 498 000,00 DZD");
    expect(parseBankTransferList(broken)?.warnings.length).toBe(1);
  });
  it("refuse un document qui n'est pas une liste de virements", () => {
    expect(parseBankTransferList("Relevé de compte 1 000,00 DZD")).toBeNull();
  });
});
