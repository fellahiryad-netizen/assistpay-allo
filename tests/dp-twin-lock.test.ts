import { describe, expect, it } from "vitest";
import { findTwin, invoiceNumberKey, twinMessage, type TwinInvoice, type TwinRequest } from "@/features/payment-requests/lib/twin-lock";

const paid: TwinInvoice = {
  id: "i1",
  legacyId: "fp-1",
  tiers: "BOULCINA SIEFEDDINE",
  numero: "FACT00742/2026",
  montant: 229248,
  status: "REGLE",
  dateOperation: "2026-11-26",
  paymentRefs: ["1468/2026AS"],
};
const subject = { tiers: "Boulcina  Siefeddine", numero: "fact 00742/2026", montant: 229248 };

describe("verrou « facture déjà réglée »", () => {
  it("normalise le numéro de facture", () => {
    expect(invoiceNumberKey("FACT00742/2026")).toBe(invoiceNumberKey("fact 00742/2026"));
    expect(invoiceNumberKey("N° 12.5")).toBe("125");
  });

  it("bloque la même facture déjà réglée (nom, numéro et montant identiques)", () => {
    const twin = findTwin(subject, [paid], []);
    expect(twin?.kind).toBe("reglee");
    expect(twinMessage(subject, twin!)).toContain("déjà réglée le 26/11/2026");
    expect(twinMessage(subject, twin!)).toContain("1468/2026AS");
  });

  it("ne bloque pas un montant, un numéro ou un prestataire différent", () => {
    expect(findTwin({ ...subject, montant: 229249 }, [paid], [])).toBeNull();
    expect(findTwin({ ...subject, numero: "FACT00743/2026" }, [paid], [])).toBeNull();
    expect(findTwin({ ...subject, tiers: "KHALED AISSA" }, [paid], [])).toBeNull();
  });

  it("ne se compare pas à la facture elle-même, ni à une facture annulée", () => {
    expect(findTwin({ ...subject, ownId: "i1" }, [paid], [])).toBeNull();
    expect(findTwin(subject, [{ ...paid, status: "ANNULE" }], [])).toBeNull();
  });

  it("ne bloque jamais une facture sans numéro", () => {
    expect(findTwin({ ...subject, numero: "" }, [paid], [])).toBeNull();
  });

  it("bloque une facture déjà en attente ailleurs", () => {
    const twin = findTwin(subject, [{ ...paid, status: "EN_ATTENTE", paymentRefs: [] }], []);
    expect(twin?.kind).toBe("facture");
  });

  it("bloque une facture déjà présente dans une autre demande, sauf la sienne", () => {
    const request: TwinRequest = { ref: "1500/2026AS", beneficiaire: "BOULCINA SIEFEDDINE", montant: 229248, pieces: ["FACTURE N°: FACT00742/2026 du 11/11/2026"], invoiceIds: ["autre"] };
    expect(findTwin(subject, [], [request])?.kind).toBe("demande");
    expect(findTwin({ ...subject, ownRefs: ["1500/2026AS"] }, [], [request])).toBeNull();
    expect(findTwin({ ...subject, ownId: "autre" }, [], [request])).toBeNull();
  });

  it("une facture déjà réglée passe avant une demande existante", () => {
    const request: TwinRequest = { ref: "1500/2026AS", beneficiaire: "BOULCINA SIEFEDDINE", montant: 229248, pieces: ["FACTURE N°: FACT00742/2026"], invoiceIds: [] };
    expect(findTwin(subject, [paid], [request])?.kind).toBe("reglee");
  });
});
