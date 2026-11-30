import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { AuthUser } from "@/features/access/types";

const detail = {
  asOf: "2026-11-30",
  query: {},
  detail: {
    scope: { company: "CAAT", activity: null },
    scopeTotal: 0,
    scopeCount: 0,
    minAge: null,
    total: 0,
    count: 0,
    branches: [
      {
        label: "Oran",
        count: 3,
        amount: 350,
        share: 100,
        oldestDate: null,
        oldestDays: null,
        lastReminder: null,
        invoices: [
          { numero: "FACT1/2026", libelle: "Honoraires", periode: "Octobre 2026", date: "2026-11-02", ageDays: 28, aging: "d0_30", amount: 100, activity: "ASSISTANCE", lastReminder: null },
          { numero: "FACT2/2026", libelle: "Bris de glace", periode: "Octobre 2026", date: "2026-11-05", ageDays: 25, aging: "d0_30", amount: 50, activity: "BDG", lastReminder: null },
          { numero: "TDA26-00085", libelle: "Direct client", periode: "", date: "2026-11-03", ageDays: 27, aging: "d0_30", amount: 200, lastReminder: null },
        ],
      },
    ],
  },
};

vi.mock("@/features/receivables/services/receivables-service", () => ({ getReceivableDetail: async () => ({ success: true, data: detail }) }));
vi.mock("@/features/journal/services/journal-service", () => ({ logAction: async () => undefined }));

const actor = { id: "u1", name: "Riad FELLAHI", isAdmin: true } as unknown as AuthUser;

describe("fichier des paiements en attente pour la DFC d'un partenaire", () => {
  beforeEach(() => vi.resetModules());

  it("écarte TDA, ne montre ni ancienneté ni relance et porte la signature", async () => {
    const { exportPartnerFile } = await import("@/features/receivables/services/receivables-partner-file");
    const result = await exportPartnerFile(actor, { annee: undefined } as never);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const book = XLSX.read(result.data.bytes, { type: "array" });
    expect(book.SheetNames).toEqual(["Situation", "Détail des factures"]);
    expect(book.Props?.Author).toBe("Riad FELLAHI");
    const text = JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets["Détail des factures"] as XLSX.WorkSheet, { header: 1 }));
    expect(text).toContain("FACT1/2026");
    expect(text).not.toContain("TDA26");
    expect(text).toContain("FACT2/2026");
    expect(text).toContain("TOTAL ASSISTANCE");
    expect(text).toContain("TOTAL BDG");
    expect(text).not.toMatch(/Ancienneté|relance/i);
    expect(JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets["Situation"] as XLSX.WorkSheet, { header: 1 }))).toContain("Établi par Riad FELLAHI");
  });
});
