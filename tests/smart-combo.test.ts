import { describe, expect, it } from "vitest";
import { findPartCombos, nearestParts, type ComboPart } from "@/features/statement/lib/smart-combo";
import { analyseLines } from "@/features/statement/services/statement-matching";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";

const part = (invoiceId: string, p: ComboPart["part"], cents: number, branch: string, date = "2026-11-17"): ComboPart => ({ key: `${invoiceId}:${p}`, invoiceId, part: p, cents, branch, tiers: "CAAT", date });

describe("recherche intelligente de combinaisons", () => {
  const parts = [part("a", "debours", 236758830, "ALGER I"), part("a", "frais", 227166740, "ALGER I"), part("o", "debours", 189608650, "ORAN"), part("o", "frais", 5236000, "ORAN"), part("t", "debours", 99457820, "TLEMCEN")];
  it("trouve un débours et des frais de deux factures", () => {
    const [best] = findPartCombos(parts, 241994830);
    expect(best?.parts.map((entry) => entry.key).sort()).toEqual(["a:debours", "o:frais"]);
    expect(best?.sameBranch).toBe(false);
  });
  it("préfère une combinaison d'une même succursale", () => {
    const more = [...parts, part("a2", "frais", 5236000, "ALGER I")];
    const [best] = findPartCombos(more, 241994830);
    expect(best?.sameBranch).toBe(true);
    expect(best?.parts.map((entry) => entry.key).sort()).toEqual(["a2:frais", "a:debours"]);
  });
  it("ne mélange pas « tout » et une partie de la même facture", () => {
    const list = [part("x", "tout", 1000, "S"), part("x", "debours", 600, "S"), part("y", "frais", 400, "S")];
    const found = findPartCombos(list, 1000, { tolerance: 0 });
    expect(found.every((combo) => !(combo.parts.some((e) => e.key === "x:tout") && combo.parts.some((e) => e.key === "x:debours")))).toBe(true);
  });
  it("donne les montants proches quand rien ne tombe juste", () => {
    const near = nearestParts(parts, 100000000, 0.02);
    expect(near[0]?.part.key).toBe("t:debours");
  });
});

function bdg(id: string, succursale: string, debours: number, frais: number): PayableInvoice {
  return { id, legacyId: `l-${id}`, sens: "CREDIT", status: "EN_ATTENTE", categorie: "BDG CAAT", tiers: "CAAT", numero: id, libelle: `SINISTRE BDG ${succursale}`, montant: debours + frais, montantGlobal: null, debours, frais, dateFacture: "2026-11-17", dateOperation: null, cheque: "", succursale, payroll: false, origine: "", paymentRefs: [], extra: { factureDebours: `${id}D`, factureFrais: `${id}F` } } as unknown as PayableInvoice;
}

describe("rapprochement : virement qui règle débours et frais de factures différentes", () => {
  const pending = [bdg("a", "Succursale Alger I", 2367588.3, 2271667.4), bdg("o", "Succursale Oran", 1896086.5, 52360)];
  const line = { key: "k", date: "2026-12-02", libelle: "Virement /o :CAAT", montant: 2419948.3, sens: "CREDIT" as const, type: "VIRMT" as const, numero: "" };
  it("le propose, à vérifier car deux succursales", () => {
    const result = analyseLines({ lines: [line], pending, recorded: [], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.items.map((item) => `${item.legacyId}:${item.part}`).sort()).toEqual(["l-a:debours", "l-o:frais"]);
    expect(result.proposals[0]?.confidence).toBe("verifier");
  });
});
