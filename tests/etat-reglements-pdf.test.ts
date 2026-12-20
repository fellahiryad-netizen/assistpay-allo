import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { drawEtatReglements, etatBranches, etatTotals, pngSize, type EtatInvoice } from "@/features/receivables/lib/etat-reglements-pdf";

const row = (branch: string, numero: string, amount: number, paid = false): EtatInvoice => ({ branch, numero, libelle: "Honoraires assistance", periode: "Septembre 2026", date: "2026-10-05", amount, ...(paid ? { paidOn: "2026-11-20", reference: "2580396" } : {}) });

describe("état des règlements en PDF", () => {
  const pending = [row("Annaba", "CAAR26-000141", 3321009.05), row("Oran", "CAAR26-000150", 500000)];
  const settled = [row("Annaba", "CAAR26-000120", 2000000, true), row("Constantine", "CAAR26-000130", 1000000, true)];

  it("calcule facturé, réglé, en attente et taux", () => {
    const totals = etatTotals({ pending, settled });
    expect(totals.billed).toBe(6821009.05);
    expect(totals.settled).toBe(3000000);
    expect(totals.pending).toBe(3821009.05);
    expect(totals.rate).toBe(44);
    const branches = etatBranches({ pending, settled });
    expect(branches.map((b) => b.label)).toEqual(["Annaba", "Oran", "Constantine"]);
    expect(branches[0]).toMatchObject({ billed: 5321009.05, settled: 2000000, pending: 3321009.05 });
  });

  it("dessine un tableau de bord et le détail, avec le logo du partenaire", () => {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const read = (file: string): Uint8Array => new Uint8Array(readFileSync(file));
    const pages = drawEtatReglements(doc, { partner: "CAAR", asOf: "2026-12-20", pending, settled }, { logo: read("public/logo-allo.png"), footer: read("public/etats/pied.png"), company: read("public/partenaires/caar.png") }, "2026-12-20T10:00:00Z", "FELLAHI Riad");
    expect(pages).toBe(3);
    expect(doc.getNumberOfPages()).toBe(3);
    expect(doc.output("arraybuffer").byteLength).toBeGreaterThan(20000);
  });

  it("répartit un grand nombre de factures sur plusieurs pages", () => {
    const many = Array.from({ length: 40 }, (_, i) => row("Oran", `F${i}`, 1000 + i));
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    expect(drawEtatReglements(doc, { partner: "CAAT", asOf: "2026-12-20", pending: many, settled: [] }, { logo: null, footer: null, company: null }, "2026-12-20T10:00:00Z")).toBe(1 + 3);
  });

  it("lit les dimensions d'un PNG", () => {
    expect(pngSize(new Uint8Array(readFileSync("public/partenaires/caar.png")))).toEqual({ w: 256, h: 158 });
    expect(pngSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
