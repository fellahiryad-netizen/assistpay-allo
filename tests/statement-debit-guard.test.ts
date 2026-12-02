import { describe, expect, it } from "vitest";
import { analyseLines, namesTiers } from "@/features/statement/services/statement-matching";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";

const inv = (tiers: string): PayableInvoice => ({ tiers } as PayableInvoice);

describe("namesTiers", () => {
  it("reconnaît un fournisseur cité dans le libellé du relevé", () => {
    expect(namesTiers("Execution virement electronique en Faveur: DEFICAR SARL", inv("DEFICAR"))).toBe(true);
    expect(namesTiers("Execution virement en Faveur: SOHAIB REZZAG LEBZA", inv("GUERFI SADEK"))).toBe(false);
  });
});

function debitInvoice(id: string, tiers: string, montant: number): PayableInvoice {
  return { id, legacyId: `l-${id}`, sens: "DEBIT", status: "EN_ATTENTE", categorie: "PRESTATAIRE", tiers, numero: id, libelle: "", montant, montantGlobal: null, debours: 0, frais: 0, dateFacture: "2026-11-01", dateOperation: null, cheque: "", succursale: "", payroll: false, origine: "", paymentRefs: [], extra: {} } as unknown as PayableInvoice;
}
const missionLine = { key: "k-mission", date: "2026-11-26", libelle: "Execution virement electronique en Faveur: SOHAIB REZZAG LEBZA", montant: 10500, sens: "DEBIT" as const, type: "VIRMT" as const, numero: "" };

describe("décaissement sans lien avec les fournisseurs", () => {
  const pending = [debitInvoice("a", "GUERFI SADEK", 2500), debitInvoice("b", "BENMOUNAH OMAR", 8000)];
  it("ne propose pas un regroupement qui tombe juste par hasard", () => {
    const result = analyseLines({ lines: [missionLine], pending, recorded: [], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.proposals).toHaveLength(0);
    expect(result.todo).toHaveLength(1);
  });
  it("le propose si un envoi de virements le confirme", () => {
    const result = analyseLines({ lines: [missionLine], pending, recorded: [], linkedInvoiceIds: new Set(), transferFor: () => "VRMNT_1" });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.items).toHaveLength(2);
  });
});
