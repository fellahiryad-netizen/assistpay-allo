import { describe, expect, it } from "vitest";
import { remaining, settle } from "@/features/invoices/services/invoice-balance";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";

/** Facture CAAR Annaba : 3 virements de 900 000 DA puis 621 009,05 DA, enregistrés l'un après l'autre comme paiements partiels. */
describe("rapprochement de plusieurs virements sur une facture", () => {
  const base = { id: "i", legacyId: "x", sens: "CREDIT", status: "EN_ATTENTE", categorie: "CAAR", tiers: "CAAR ANNABA", numero: "CAAR26-000141", libelle: "Septembre", montant: 3321009.05, debours: 0, frais: 0, succursale: "", extra: {}, cheque: "", dateOperation: null, dateFacture: "2026-11-24", mode: "VIREMENT", payroll: false } as unknown as PayableInvoice;
  it("chaque virement est un paiement partiel, le dernier solde la facture", () => {
    let invoice = base;
    const amounts = [900000, 900000, 900000, 621009.05];
    amounts.forEach((montant, index) => {
      const amount = Math.round(Math.min(remaining(invoice), montant) * 100) / 100;
      const change = settle(invoice, "tout", { date: "2026-12-17", mode: "VIREMENT", numero: String(2580395 + index) }, amount);
      invoice = { ...invoice, status: change.status as PayableInvoice["status"], extra: change.extra } as PayableInvoice;
      expect(change.status).toBe(index === 3 ? "REGLE" : "EN_ATTENTE");
    });
    expect(invoice.extra.paiements?.map((p) => p.montant)).toEqual([900000, 900000, 900000, 621009.05]);
  });
});
