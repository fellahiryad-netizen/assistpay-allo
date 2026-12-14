import { describe, expect, it } from "vitest";
import { analyseLines } from "@/features/statement/services/statement-matching";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";

/** Facture BDG CAAT de Ghardaïa d'octobre 2026 : débours 4 680 826,92 + frais 130 424,00 TTC. */
const ghardaia = {
  id: "g-oct", legacyId: "fx-acd5f855", sens: "CREDIT", status: "EN_ATTENTE", categorie: "BDG CAAT", tiers: "CAAT Ghardaia", numero: "CAAT26-000179&000180BDG",
  libelle: "SINISTRE BDG OCTOBRE 2026/CAAT-Succursale-GHARDAIA", montant: 4_811_250.92, montantGlobal: null, debours: 4_680_826.92, frais: 130_424, dateFacture: "2026-11-05",
  dateOperation: null, cheque: "", succursale: "Succursale Ghardaia", payroll: false, origine: "", paymentRefs: [], extra: { fraisHT: 109600, deboursHT: 3933468 },
} as unknown as PayableInvoice;
const fraisLine = { key: "k1", date: "2026-12-12", libelle: "Virt Telecompens/donneur d'ordre: CAAT SPA SUCCURSALE GHARDAIA", montant: 130_424, sens: "CREDIT" as const, type: "VIRMT" as const, numero: "" };
const deboursLine = { key: "k2", date: "2026-12-13", libelle: "Virement /o :CAAT SPA SUCCURSALE GHARDAIA", montant: 4_680_826.92, sens: "CREDIT" as const, type: "VIRMT" as const, numero: "" };

describe("virements de la succursale de Ghardaïa", () => {
  it("la banque écrit GHARDAIA, la facture aussi : les deux paiements sont proposés (frais, puis débours)", () => {
    const result = analyseLines({ lines: [fraisLine, deboursLine], pending: [ghardaia], recorded: [], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.todo).toHaveLength(0);
    expect(result.proposals).toHaveLength(2);
    const parts = result.proposals.map((proposal) => `${proposal.items[0]?.invoiceId}:${proposal.items[0]?.part}`).sort();
    expect(parts).toEqual(["g-oct:debours", "g-oct:frais"]);
  });
  it("une facture d'une autre succursale n'est toujours pas proposée", () => {
    const oran = { ...ghardaia, id: "oran", succursale: "Oran", tiers: "CAAT Oran", libelle: "SINISTRE BDG OCTOBRE 2026/CAAT-Succursale-ORAN" } as unknown as PayableInvoice;
    const result = analyseLines({ lines: [fraisLine], pending: [oran], recorded: [], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.proposals).toHaveLength(0);
  });
});
