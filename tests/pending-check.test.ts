import { describe, expect, it } from "vitest";
import { suspectPendingInvoices, type PendingCheckInvoice } from "@/features/treasury/lib/pending-check";

const inv = (id: string, numero: string, tiers: string, montant: number, date = "2026-11-22"): PendingCheckInvoice => ({ id, numero, tiers, montant, date });

describe("contrôle des factures en attente", () => {
  it("repère deux factures dont le total est celui d'une facture groupée déjà réglée", () => {
    const pending = [inv("a", "BDG00322/2026", "BRAHIM GLASS AUTO", 634000), inv("b", "BDG00323/2026", "BRAHIM GLASS AUTO", 306300), inv("c", "BDG00400/2026", "BRAHIM GLASS AUTO", 50000)];
    const out = suspectPendingInvoices(pending, [{ numero: "N°BDG00322/2026 ET BDG00323", tiers: "BRAHIM GLASS AUTO", montant: 940300 }], [], []);
    expect(out).toHaveLength(1);
    expect(out[0]?.kind).toBe("doublon");
    expect(out[0]?.numeros).toEqual(["BDG00322/2026", "BDG00323/2026"]);
  });
  it("repère un virement de lot validé du même montant, après la facture", () => {
    const out = suspectPendingInvoices([inv("a", "F1", "DUPONT JEAN", 1000)], [], [{ ref: "VRMNT_ASSIS_6", name: "DUPONT JEAN", montant: 1000, date: "2026-11-30" }], []);
    expect(out[0]?.kind).toBe("lot");
  });
  it("ignore un virement antérieur à la facture ou de montant différent", () => {
    const pending = [inv("a", "F1", "DUPONT JEAN", 1000, "2026-12-05")];
    expect(suspectPendingInvoices(pending, [], [{ ref: "L", name: "DUPONT JEAN", montant: 1000, date: "2026-11-30" }, { ref: "M", name: "DUPONT JEAN", montant: 1200, date: "2026-12-10" }], [])).toEqual([]);
  });
  it("repère un débit du relevé au nom du prestataire", () => {
    const out = suspectPendingInvoices([inv("a", "2616315632", "HAMADAS ABDERAHMANE", 7432, "2026-12-03")], [], [], [{ libelle: "Execution virement électronique en Faveur:  HAMADAS  ABDERRAHMANE", montant: 7432, date: "2026-12-06" }]);
    expect(out[0]?.kind).toBe("releve");
    const ok = suspectPendingInvoices([inv("a", "X", "HAMADAS ABDERRAHMANE", 7432, "2026-12-03")], [], [], [{ libelle: "Execution virement électronique en Faveur:  HAMADAS  ABDERRAHMANE", montant: 7432, date: "2026-12-06" }]);
    expect(ok[0]?.kind).toBe("releve");
  });
  it("ne signale pas une facture sans correspondance", () => {
    expect(suspectPendingInvoices([inv("a", "F1", "DUPONT JEAN", 1000)], [{ numero: "F0", tiers: "AUTRE PERSONNE", montant: 1000 }], [], [])).toEqual([]);
  });
});
