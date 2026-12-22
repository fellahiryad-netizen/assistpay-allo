import { describe, expect, it } from "vitest";
import { analyseLines } from "@/features/statement/services/statement-matching";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";

function paid(id: string, tiers: string, montant: number, dateOperation: string): PayableInvoice {
  return { id, legacyId: `l-${id}`, sens: "DEBIT", status: "REGLE", categorie: "PRESTATAIRE", tiers, numero: "", libelle: "", montant, montantGlobal: null, debours: 0, frais: 0, dateFacture: "2026-03-01", dateOperation, cheque: "", succursale: "", payroll: false, origine: "", paymentRefs: [], extra: {} } as unknown as PayableInvoice;
}
const line = (libelle: string, date = "2026-11-10") => ({ key: "k1", date, libelle, montant: 900000, sens: "DEBIT" as const, type: "VIRMT" as const, numero: "" });
const run = (libelle: string, recorded: PayableInvoice[]) => analyseLines({ lines: [line(libelle)], pending: [], recorded, linkedInvoiceIds: new Set(), transferFor: () => null });

/** Un montant rond identique ne suffit pas à déclarer un décaissement « déjà enregistré ». */
describe("« déjà enregistré » : preuve du nom pour un décaissement", () => {
  it("ne rattache pas à une facture réglée d'un autre prestataire, même au même montant", () => {
    const result = run("Execution virement electronique en Faveur: DUPONT PAUL", [paid("a", "AUTRE PRESTATAIRE SARL", 900000, "2026-03-15")]);
    expect(result.recorded).toHaveLength(0);
    expect(result.todo).toHaveLength(1);
  });
  it("rattache quand le libellé cite le prestataire de la facture réglée", () => {
    const result = run("Execution virement electronique en Faveur: AUTRE PRESTATAIRE SARL", [paid("a", "AUTRE PRESTATAIRE SARL", 900000, "2026-11-09")]);
    expect(result.recorded).toHaveLength(1);
  });
  it("ne rattache pas une facture réglée proche en date mais d'un autre prestataire", () => {
    const result = run("Execution virement electronique en Faveur: DUPONT PAUL", [paid("b", "AUTRE PRESTATAIRE SARL", 900000, "2026-11-09")]);
    expect(result.recorded).toHaveLength(0);
    expect(result.todo).toHaveLength(1);
  });
});
