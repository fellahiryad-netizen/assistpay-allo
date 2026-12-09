import { describe, expect, it } from "vitest";
import { dpUpdateSchema } from "@/features/payment-requests/schemas";
import { grossAmount, netAmount, readRetenue, retenueTotal } from "@/features/payment-requests/lib/retenue";

describe("retenue sur demande de paiement", () => {
  const lignes = [
    { dossier: "A147308", facture: "FACT00650/2026", date: "2026-10-04", montant: 12000.5 },
    { dossier: "A149008", facture: "", date: "", montant: 8000 },
  ];

  it("additionne les dossiers à tort et calcule le net", () => {
    expect(retenueTotal(lignes)).toBe(20000.5);
    expect(netAmount(100000, lignes)).toBe(79999.5);
    expect(grossAmount(79999.5, { total: 20000.5 })).toBe(100000);
    expect(grossAmount(50000, null)).toBe(50000);
  });

  it("ne descend jamais sous zéro", () => {
    expect(netAmount(5000, lignes)).toBe(0);
  });

  it("lit la retenue de façon tolérante", () => {
    expect(readRetenue({})).toBeNull();
    expect(readRetenue({ retenue: "x" })).toBeNull();
    expect(readRetenue({ retenue: { lignes: [{ dossier: "A1", montant: -5 }, null, { montant: "abc" }] } })).toBeNull();
    const lu = readRetenue({ retenue: { lignes: [{ dossier: "A1", facture: "FACT0001/2026", date: "2026-10-01", montant: "1500" }, { montant: 0 }], motif: "Surplus de septembre" } });
    expect(lu).toEqual({ lignes: [{ dossier: "A1", facture: "FACT0001/2026", date: "2026-10-01", montant: 1500 }], motif: "Surplus de septembre", total: 1500 });
  });

  it("valide la retenue dans le formulaire de la demande", () => {
    const base = { id: "x", date: "", beneficiaire: "dupont", montant: 79999.5, mode: "VIRMT", produit: "Autre", pieces: [] };
    expect(dpUpdateSchema.safeParse(base).success).toBe(true);
    const ok = dpUpdateSchema.safeParse({ ...base, retenue: { lignes, motif: "Surplus" } });
    expect(ok.success).toBe(true);
    expect(dpUpdateSchema.safeParse({ ...base, retenue: { lignes: [{ dossier: "", facture: "", date: "", montant: 100 }], motif: "" } }).success).toBe(false);
    expect(dpUpdateSchema.safeParse({ ...base, retenue: { lignes: [{ dossier: "A1", facture: "", date: "", montant: 0 }], motif: "" } }).success).toBe(false);
  });
});
