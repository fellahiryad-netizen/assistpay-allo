import { describe, expect, it } from "vitest";
import { PARTNERS, branchKey, guessPartner, partnerConfig, partnerOfCategory, productOfCategory, sameBranch } from "@/features/statement/lib/partner-choice";

describe("parcours d'affectation : partenaire, succursale, produit", () => {
  it("seules la CAAT et la CAAR ont des succursales", () => {
    expect(PARTNERS.filter((partner) => partner.branches.length > 0).map((partner) => partner.key)).toEqual(["CAAT", "CAAR"]);
  });
  it("le BDG existe avec la CAAT, la GAM et TRUST, pas avec MLA", () => {
    expect(PARTNERS.filter((partner) => partner.products.includes("BDG")).map((partner) => partner.key)).toEqual(["CAAT", "GAM", "TRUST"]);
    expect(partnerConfig("MLA").products).toEqual(["Assistance"]);
  });
  it("rattache les catégories de factures au bon partenaire et au bon produit", () => {
    expect(partnerOfCategory("BDG CAAT")).toBe("CAAT");
    expect(partnerOfCategory("GAM BDG")).toBe("GAM");
    expect(partnerOfCategory("Trust BDG")).toBe("TRUST");
    expect(partnerOfCategory("Honoraire GAM")).toBe("GAM");
    expect(partnerOfCategory("Remboursement Client")).toBe("AUTRE");
    expect(productOfCategory("BDG CAAT")).toBe("BDG");
    expect(productOfCategory("Frais de gestion BDG")).toBe("BDG");
    expect(productOfCategory("CAAT")).toBe("Assistance");
  });
  it("devine le partenaire d'après le libellé de la banque", () => {
    expect(guessPartner("Virement /o :CAAT SPA SUCCURSALE GHARDAIA")).toBe("CAAT");
    expect(guessPartner("Virt Telecompens/donneur d'ordre: GENERALE ASSURANCE MEDITER")).toBe("GAM");
    expect(guessPartner("Virement MAGHREB LEASING ALGERIE")).toBe("MLA");
    expect(guessPartner("Virement divers")).toBeNull();
  });
  it("Ghardaïa et Sud sont la même succursale, les autres restent distinctes", () => {
    expect(sameBranch("Ghardaïa", "Sud")).toBe(true);
    expect(sameBranch("Sud", "Sud")).toBe(true);
    expect(sameBranch("Alger I", "Alger II")).toBe(false);
    expect(sameBranch("Sétif", "Sétif")).toBe(true);
    expect(sameBranch("Chéraga (Alger)", "Cheraga")).toBe(true);
    expect(sameBranch("", "Oran")).toBe(false);
    expect(branchKey("Ghardaïa")).toBe("SUD");
  });
});
