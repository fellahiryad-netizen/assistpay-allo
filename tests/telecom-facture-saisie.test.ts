import { describe, expect, it } from "vitest";
import { telecomInputProblem } from "@/features/telecom/lib/telecom";
import { extraWithTelecom, readTelecom } from "@/features/invoices/services/invoice-extra";

describe("Saisie télécom sur une facture fournisseur", () => {
  it("ne contrôle rien pour un tiers qui n'est pas un opérateur", () => {
    expect(telecomInputProblem("CHEBOUT PARE BRISE", null, true)).toBeNull();
  });

  it("exige les mois à la création", () => {
    expect(telecomInputProblem("MOBILIS", null, true)).toMatch(/premier mois/);
    expect(telecomInputProblem("MOBILIS", null, false)).toBeNull();
    expect(telecomInputProblem("MOBILIS", { periode: "2026-09", periodeFin: "2026-10", ligne: "" }, true)).toBeNull();
  });

  it("exige le type de ligne pour Algérie Télécom, pas pour les autres", () => {
    expect(telecomInputProblem("ALGERIE TELECOM", { periode: "2026-07", periodeFin: "2026-08", ligne: "" }, true)).toMatch(/type de ligne/);
    expect(telecomInputProblem("ALGERIE TELECOM", { periode: "2026-07", periodeFin: "2026-08", ligne: "Ligne fixe" }, true)).toBeNull();
    expect(telecomInputProblem("OOREDOO", { periode: "2026-01", periodeFin: "", ligne: "" }, true)).toBeNull();
  });

  it("refuse un dernier mois avant le premier", () => {
    expect(telecomInputProblem("MOBILIS", { periode: "2026-10", periodeFin: "2026-09", ligne: "" }, true)).toMatch(/dernier/);
  });

  it("écrit les mois et la ligne sans perdre les autres clés, et les relit", () => {
    const extra = extraWithTelecom({ refPaiement: "TT1", activite: "autre" }, "ALGERIE TELECOM", { periode: "2026-07", periodeFin: "2026-08", ligne: "Ligne fixe" });
    expect(extra).toMatchObject({ refPaiement: "TT1", activite: "autre", moisTelecom: { periode: "2026-07", periodeFin: "2026-08" }, ligneTelecom: "Ligne fixe" });
    expect(readTelecom(extra)).toEqual({ periode: "2026-07", periodeFin: "2026-08", ligne: "Ligne fixe" });
  });

  it("laisse l'extra intact sans saisie ou pour un autre tiers", () => {
    expect(extraWithTelecom({ a: 1 }, "MOBILIS", null)).toEqual({ a: 1 });
    expect(extraWithTelecom({ a: 1 }, "AUTRE", { periode: "2026-01", periodeFin: "", ligne: "" })).toEqual({ a: 1 });
    expect(readTelecom({})).toBeNull();
  });
});
