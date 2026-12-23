import { describe, expect, it } from "vitest";
import { lineGap, type GapInvoice, type GapRef } from "@/features/statement/lib/line-gap";

const inv = (montant: number, extra: Partial<GapInvoice> = {}): GapInvoice => ({ status: "REGLE", montant, debours: 0, frais: 0, paiements: [], ...extra });
const tout = (invoice: GapInvoice | null): GapRef => ({ part: "tout", invoice });
const line = (montant: number, libelle = "VRMNT_ASSIS_13", numero = "", date = "2026-12-17") => ({ libelle, numero, date, montant });

/** Contrôle d'un virement : ce que les factures ont reçu de cette ligne doit égaler son montant. */
describe("écart d'une ligne du relevé", () => {
  it("ne signale rien quand les paiements notés égalent la ligne, retenue exclue", () => {
    const baiba = inv(954452, { paiements: [{ date: "2026-12-17", type: "VIREMENT", numero: "VRMNT_ASSIS_13", montant: 862202 }, { date: "2026-12-17", type: "RETENUE", numero: "Retenue 1621/2026AS", montant: 92250 }] });
    expect(lineGap(line(862202), [tout(baiba)])).toBeNull();
  });
  it("une facture payée en deux virements ne compte que sa part dans celui-ci", () => {
    const bouafia = inv(1236661, { paiements: [{ date: "2026-11-12", numero: "VRMNT_ASSIS_4", montant: 618330.5 }, { date: "2026-11-20", numero: "VRMNT_ASSIS_5", montant: 618330.5 }] });
    expect(lineGap(line(618330.5, "VRMNT_ASSIS_4", "", "2026-11-12"), [tout(bouafia)])).toBeNull();
  });
  it("signale une facture en trop dans le virement (cas des 19 568 DA)", () => {
    const refs = [tout(inv(75985)), tout(inv(19568))];
    const gap = lineGap(line(75985), refs);
    expect(gap?.diff).toBe(19568);
    expect(gap?.reasons).toContain("les factures rattachées dépassent la ligne");
  });
  it("signale un virement non couvert par ses factures", () => {
    const gap = lineGap(line(1000), [tout(inv(600))]);
    expect(gap?.diff).toBe(-400);
  });
  it("accepte plusieurs factures qui font exactement la ligne (5 × 61 880 DA)", () => {
    expect(lineGap(line(309400, "Virement COMPUSAVE"), Array.from({ length: 5 }, () => tout(inv(61880))))).toBeNull();
  });
  it("signale une facture disparue, annulée ou encore en attente", () => {
    expect(lineGap(line(100), [tout(null)])?.reasons[0]).toContain("n'existe plus");
    expect(lineGap(line(100), [tout(inv(100, { status: "ANNULE" }))])?.reasons.join()).toContain("annulée");
    expect(lineGap(line(100), [tout(inv(100, { status: "EN_ATTENTE" }))])?.reasons.join()).toContain("en attente");
  });
  it("ne devine pas : un paiement qu'on ne sait pas attribuer ne déclenche pas d'écart de montant", () => {
    const flou = inv(500, { paiements: [{ date: "2026-10-01", numero: "AUTRE", montant: 250 }, { date: "2026-12-17", numero: "AUTRE2", montant: 250 }] });
    expect(lineGap(line(250), [tout(flou)])).toBeNull();
  });
  it("une ligne sans rattachement n'est pas contrôlée", () => {
    expect(lineGap(line(100), [])).toBeNull();
  });

  it("n'est pas un écart : facture BDG réglée en deux temps (débours puis frais)", () => {
    const bdg = { status: "EN_ATTENTE", montant: 2419948.3, debours: 2375948.3, frais: 44000, paiements: [] };
    expect(lineGap({ libelle: "Virement CAAT", numero: "", date: "2026-12-02", montant: 2375948.3 }, [{ part: "debours", invoice: bdg }])).toBeNull();
    expect(lineGap({ libelle: "Virement CAAT", numero: "", date: "2026-12-02", montant: 44000 }, [{ part: "frais", invoice: bdg }])).toBeNull();
  });
  it("ne devine pas la part payée d'une facture BDG encore en attente rattachée en entier", () => {
    const bdg = { status: "EN_ATTENTE", montant: 100, debours: 80, frais: 20, paiements: [] };
    expect(lineGap({ libelle: "V", numero: "", date: "2026-12-02", montant: 80 }, [{ part: "tout", invoice: bdg }])).toBeNull();
  });

  it("accepte l'arrondi de la banque sur des factures en « ,50 » (0,50 DA par facture)", () => {
    const inv = (montant: number) => ({ part: "tout" as const, invoice: { status: "REGLE", montant, debours: 0, frais: 0, paiements: [] } });
    const refs = [inv(1000.5), inv(2000.5), inv(3000.5), inv(500)];
    expect(lineGap({ libelle: "L", numero: "", date: "2026-10-21", montant: 6500 }, refs)).toBeNull();
    expect(lineGap({ libelle: "L", numero: "", date: "2026-10-21", montant: 6490 }, refs)).not.toBeNull();
  });
});
