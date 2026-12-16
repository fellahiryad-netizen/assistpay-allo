import { describe, expect, it } from "vitest";
import { invoiceItems } from "@/features/treasury/lib/payables";

describe("demande de paiement dans l'échéancier", () => {
  it("reporte la référence et la date de la demande sur la ligne de facture", () => {
    const items = invoiceItems([{ id: "a", numero: "F1", tiers: "X", categorie: "Prestataire BDG", libelle: "", dateFacture: "2026-11-22", remaining: 100, demande: { ref: "1530/2026AS", date: "2026-11-25" } }, { id: "b", numero: "F2", tiers: "Y", categorie: "Fournisseur", libelle: "", dateFacture: null, remaining: 50 }], "2026-12-16", "2026-12-16");
    expect(items[0]?.demande).toEqual({ ref: "1530/2026AS", date: "2026-11-25" });
    expect(items[1]?.demande).toBeNull();
  });
});
