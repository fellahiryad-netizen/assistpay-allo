import { describe, expect, it } from "vitest";
import { DEFAULT_REFUND_COMPANIES, normalizeCompany, readRefund, refundNature, summarizeRefunds, type RefundRow } from "@/features/refunds/lib/refunds";

const row = (compagnie: string, succursale: string, montant: number): RefundRow => ({ id: `${compagnie}${succursale}${montant}`, ref: "1/2026", date: "2026-11-02", beneficiaire: "CLIENT", montant, nature: "", compagnie, succursale, statut: "Émise" });

describe("remboursements clients", () => {
  it("propose CAAT, CAAR, GAM et TRUST, avec succursales pour CAAT et CAAR", () => {
    expect(DEFAULT_REFUND_COMPANIES.map((company) => company.nom)).toEqual(["CAAT", "CAAR", "GAM", "TRUST", "EMPLOYÉS ALLO ASSISTANCE"]);
    expect(refundNature({ compagnie: "EMPLOYÉS ALLO ASSISTANCE", succursale: "" })).toBe("Remboursement employé – EMPLOYÉS ALLO ASSISTANCE");
    expect(DEFAULT_REFUND_COMPANIES.find((company) => company.nom === "CAAR")?.succursales).toContain("Annaba");
    expect(DEFAULT_REFUND_COMPANIES.find((company) => company.nom === "GAM")?.succursales).toHaveLength(0);
  });
  it("écrit la nature et relit le rattachement", () => {
    expect(refundNature({ compagnie: "CAAR", succursale: "Annaba" })).toBe("Remboursement client – CAAR – Annaba");
    expect(refundNature({ compagnie: "GAM", succursale: "" })).toBe("Remboursement client – GAM");
    expect(readRefund({ remboursement: { compagnie: "CAAT", succursale: "Oran" } })).toEqual({ compagnie: "CAAT", succursale: "Oran" });
    expect(readRefund({})).toBeNull();
    expect(readRefund(null)).toBeNull();
  });
  it("normalise le nom d'une nouvelle compagnie", () => {
    expect(normalizeCompany("  atlas   assurance ")).toBe("ATLAS ASSURANCE");
  });
  it("totalise par compagnie puis par succursale", () => {
    const summary = summarizeRefunds([row("CAAR", "Annaba", 100), row("CAAR", "Annaba", 50.5), row("CAAR", "Oran", 20), row("GAM", "", 10)]);
    expect(summary.byCompany).toEqual([
      { label: "CAAR", count: 3, total: 170.5 },
      { label: "GAM", count: 1, total: 10 },
    ]);
    expect(summary.bySuccursale).toHaveLength(1);
    expect(summary.bySuccursale[0]?.rows[0]).toEqual({ label: "Annaba", count: 2, total: 150.5 });
  });
});

import * as XLSX from "xlsx";
import { writeWorkbook } from "@/lib/spreadsheet";

describe("export signé", () => {
  it("garde le nom du compte connecté dans les propriétés du fichier", () => {
    const bytes = writeWorkbook([{ name: "Synthèse", rows: [["a", 1]] }], { author: "Riad FELLAHI", title: "Remboursements clients" });
    const book = XLSX.read(bytes, { type: "array" });
    expect(book.Props?.Author).toBe("Riad FELLAHI");
    expect(book.Props?.LastAuthor).toBe("Riad FELLAHI");
  });
});

import { mentionsRefund, refundStatus } from "@/features/refunds/lib/refunds";

describe("remboursement incomplet", () => {
  it("reconnaît le mot remboursement quelle que soit la forme", () => {
    expect(mentionsRefund("Remboursement client")).toBe(true);
    expect(mentionsRefund("REMBOURSEMENT PRIME")).toBe(true);
    expect(mentionsRefund("Règlement de facture prestataire")).toBe(false);
  });
  it("est incomplet tant que la compagnie n'est pas choisie", () => {
    expect(refundStatus({ remboursement: { compagnie: "", succursale: "" } }, "Remboursement")).toBe("incomplet");
    expect(refundStatus({}, "Remboursement client")).toBe("incomplet");
    expect(refundStatus({ remboursement: { compagnie: "CAAR", succursale: "Annaba" } }, "Remboursement client – CAAR – Annaba")).toBe("complet");
    expect(refundStatus({}, "Règlement de facture prestataire")).toBeNull();
  });
});
