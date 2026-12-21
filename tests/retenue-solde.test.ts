import { describe, expect, it } from "vitest";
import { remaining, settle, type PayableInvoice } from "@/features/invoices/services/invoice-balance";

const invoice = (extra: PayableInvoice["extra"]): PayableInvoice => ({
  id: "1", legacyId: "fp-1", sens: "DEBIT", status: "EN_ATTENTE", categorie: "Prestataire assistance routière", tiers: "BAIBA FAYCAL", numero: "FACT00786/2026", libelle: "",
  montant: 954452, montantGlobal: null, debours: 0, frais: 0, dateFacture: "2026-12-06", dateOperation: null, cheque: "", succursale: "", payroll: false, origine: "factures prestataires", paymentRefs: ["1621/2026AS"], extra,
});

const pay = { date: "2026-12-17", mode: "VIREMENT" as const, numero: "VRMNT_ASSIS_13" };

describe("Facture avec retenue sur la demande de paiement", () => {
  it("est soldée quand le net est payé : la retenue compte comme réglée", () => {
    const result = settle(invoice({ retenueDp: 92250 }), "tout", pay, 862202);
    expect(result.status).toBe("REGLE");
    expect(result.dateOperation).toBe("2026-12-17");
    expect(result.extra.paiements?.map((p) => [p.type, p.montant])).toEqual([["VIREMENT", 862202], ["RETENUE", 92250]]);
  });

  it("reste en attente si le net payé est inférieur", () => {
    const result = settle(invoice({ retenueDp: 92250 }), "tout", pay, 500000);
    expect(result.status).toBe("EN_ATTENTE");
    expect(result.extra.paiements).toHaveLength(1);
  });

  it("sans retenue, le comportement ne change pas (paiement partiel = en attente)", () => {
    const result = settle(invoice({}), "tout", pay, 862202);
    expect(result.status).toBe("EN_ATTENTE");
    expect(remaining({ ...invoice({ paiements: result.extra.paiements }) })).toBe(92250);
  });

  it("un règlement complet solde la facture sans ligne de retenue", () => {
    const result = settle(invoice({ retenueDp: 92250 }), "tout", pay, 954452);
    expect(result.status).toBe("REGLE");
    expect(result.extra.paiements?.map((p) => p.type)).toEqual(["VIREMENT"]);
  });
});
