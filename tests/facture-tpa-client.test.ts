import { describe, expect, it } from "vitest";
import { invoiceInputSchema } from "@/features/invoices/schemas";

const base = { sens: "CREDIT", status: "EN_ATTENTE", categorie: "TPA", tiers: "GAM ASSURANCE", numero: "FACT0020/2026", libelle: "Sinistre", montant: 1000, dateFacture: "2026-12-01" };

describe("client d'une facture TPA", () => {
  it("accepte la compagnie comme client", () => {
    expect(invoiceInputSchema.safeParse(base).success).toBe(true);
  });
  it("refuse Allo Assistance comme client d'une facture TPA", () => {
    const result = invoiceInputSchema.safeParse({ ...base, tiers: "ALLO Assistance" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toContain("compagnie");
  });
  it("ne touche pas les autres catégories ni les factures fournisseur", () => {
    expect(invoiceInputSchema.safeParse({ ...base, categorie: "GAM", tiers: "ALLO Assistance" }).success).toBe(true);
    expect(invoiceInputSchema.safeParse({ ...base, sens: "DEBIT", categorie: "Prestataire TPA", tiers: "ALLO Assistance", activite: "autre" }).success).toBe(true);
  });
});
