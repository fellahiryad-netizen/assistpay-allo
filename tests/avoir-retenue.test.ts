import { describe, expect, it } from "vitest";
import { buildAvoirRetenue, AVOIR_RETENUE_MAX_LINES } from "@/features/payment-requests/lib/avoir-retenue";

const request = (retenue: Parameters<typeof buildAvoirRetenue>[0]["retenue"]) => ({ ref: "1231/2026AS", date: "2026-12-23", beneficiaire: "BAIBA", adresse: "Alger", montant: 90000, retenue });

describe("avoir sur retenue", () => {
  it("n'existe pas sans retenue", () => {
    expect(buildAvoirRetenue(request(null))).toBeNull();
  });
  it("reprend exactement le total de la retenue, avec brut et net", () => {
    const lignes = [
      { dossier: "A1", facture: "F1", date: "2026-10-01", montant: 12000.5 },
      { dossier: "A2", facture: "F2", date: "", montant: 7999.5 },
    ];
    const data = buildAvoirRetenue(request({ lignes, motif: "Trop-versé", total: 20000 }));
    expect(data?.num).toBe("AV-1231/2026AS");
    expect(data?.total).toBe(20000);
    expect(data?.brut).toBe(110000);
    expect(data?.net).toBe(90000);
    expect(data?.masquees).toBe(0);
  });
  it("limite le nombre de lignes imprimées et signale les autres", () => {
    const lignes = Array.from({ length: AVOIR_RETENUE_MAX_LINES + 3 }, (_, i) => ({ dossier: `D${i}`, facture: "", date: "", montant: 100 }));
    const data = buildAvoirRetenue(request({ lignes, motif: "", total: lignes.length * 100 }));
    expect(data?.lignes).toHaveLength(AVOIR_RETENUE_MAX_LINES);
    expect(data?.masquees).toBe(3);
    expect(data?.total).toBe(lignes.length * 100);
  });
});
