import { describe, expect, it } from "vitest";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";
import { analyseLines } from "@/features/statement/services/statement-matching";
import type { ParsedLine } from "@/features/statement/types";

function invoice(id: string, montant: number): PayableInvoice {
  return {
    id,
    legacyId: `l-${id}`,
    sens: "CREDIT",
    status: "EN_ATTENTE",
    categorie: "GAM",
    tiers: "GAM ASSURANCE",
    numero: id,
    libelle: "Honoraire",
    montant,
    montantGlobal: null,
    debours: 0,
    frais: 0,
    dateFacture: "2026-08-16",
    dateOperation: null,
    cheque: "",
    succursale: "",
    payroll: false,
    origine: "",
    paymentRefs: [],
    extra: {},
  } as unknown as PayableInvoice;
}

const line: ParsedLine = { key: "k1", date: "2026-12-06", libelle: "REMISE CHEQUE 7992843", montant: 12641131.05, sens: "CREDIT", type: "CHEQUE", numero: "7992843" };

describe("rapprochement d'un chèque en remise", () => {
  it("propose d'un coup toutes les factures du chèque, avec certitude", () => {
    const pending = [invoice("a", 9486444.13), invoice("b", 1560865.62), invoice("c", 68335.75), invoice("d", 1525485.55), invoice("autre", 500)];
    const result = analyseLines({ lines: [line], pending, recorded: [], linkedInvoiceIds: new Set(), transferFor: () => null, remises: [{ id: "r1", numero: "7992843", montant: 12641131.05, invoiceIds: ["a", "b", "c", "d"] }] });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.items.map((item) => item.invoiceId).sort()).toEqual(["a", "b", "c", "d"]);
    expect(result.proposals[0]?.confidence).toBe("sur");
  });
  it("ne propose rien si une facture du chèque n'est plus en attente", () => {
    const pending = [invoice("a", 9486444.13)];
    const result = analyseLines({ lines: [line], pending, recorded: [], linkedInvoiceIds: new Set(), transferFor: () => null, remises: [{ id: "r1", numero: "7992843", montant: 12641131.05, invoiceIds: ["a", "b"] }] });
    expect(result.proposals).toHaveLength(0);
  });
});
