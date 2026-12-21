import { describe, expect, it } from "vitest";
import { DEFAULT_REFUND_COMPANIES, normalizeCompany, readRefund, refundNature, resolveRefund, summarizeRefunds, type RefundRow } from "@/features/refunds/lib/refunds";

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

import { requestDate } from "@/features/refunds/lib/refunds";

describe("date d'établissement d'une ancienne demande", () => {
  it("garde la date enregistrée", () => {
    expect(requestDate("2026-03-05", { factures: [{ n: "1", d: "2026-02-01" }] })).toBe("2026-03-05");
  });
  it("reprend la date de la facture quand la demande n'en a pas", () => {
    expect(requestDate(null, { factures: [{ n: "", d: "" }, { n: "2", d: "2026-09-27" }] })).toBe("2026-09-27");
  });
  it("reste vide quand rien n'est connu", () => {
    expect(requestDate(null, { factures: [{ n: "", d: "" }] })).toBeNull();
    expect(requestDate(null, null)).toBeNull();
  });
});

describe("Remboursement lu dans le canevas fournisseurs (compagnie et succursale)", () => {
  const companies = DEFAULT_REFUND_COMPANIES;

  it("GAM et TRUST : succursale = Direction générale, agence facultative", () => {
    expect(resolveRefund("gam assurance", "", companies, "Agence Kouba")).toEqual({ ok: true, info: { compagnie: "GAM", succursale: "Direction générale", agence: "Agence Kouba" } });
    expect(resolveRefund("TRUST", "Alger", companies, "Hydra")).toEqual({ ok: true, info: { compagnie: "TRUST", succursale: "Direction générale", agence: "Hydra" } });
    expect(resolveRefund("GAM", "", companies)).toEqual({ ok: true, info: { compagnie: "GAM", succursale: "Direction générale" } });
    expect(resolveRefund("trust", "", companies)).toEqual({ ok: true, info: { compagnie: "TRUST", succursale: "Direction générale" } });
  });

  it("exige la succursale et l'agence pour CAAT et CAAR, et reconnaît la succursale (Alger 1, ALGER I, accents)", () => {
    expect(resolveRefund("CAAT", "alger 1", companies, "75705")).toEqual({ ok: true, info: { compagnie: "CAAT", succursale: "Alger I", agence: "75705" } });
    expect(resolveRefund("caat", "ALGER III", companies, "X")).toEqual({ ok: true, info: { compagnie: "CAAT", succursale: "Alger III", agence: "X" } });
    expect(resolveRefund("CAAR", "bouzareah", companies, "X")).toEqual({ ok: true, info: { compagnie: "CAAR", succursale: "Bouzaréah", agence: "X" } });
    expect(resolveRefund("CAAT", "", companies, "X")).toMatchObject({ ok: false });
    expect(resolveRefund("CAAR", "Sétif", companies, "X")).toMatchObject({ ok: false });
    expect(resolveRefund("CAAR", "Annaba", companies)).toMatchObject({ ok: false });
  });

  it("la nature imprimée reprend compagnie, succursale et agence", () => {
    expect(refundNature({ compagnie: "TRUST", succursale: "Direction générale", agence: "Hydra" })).toBe("Remboursement client – TRUST – Direction générale – agence Hydra");
  });

  it("refuse une compagnie manquante ou inconnue", () => {
    expect(resolveRefund("", "", companies)).toMatchObject({ ok: false });
    expect(resolveRefund("AXA", "", companies)).toMatchObject({ ok: false });
  });
});
