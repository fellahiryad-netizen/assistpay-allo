import { describe, expect, it } from "vitest";
import { AVOIR_RETENUE_MAX_LINES, buildAvoirRetenue, missingFiscal, nextAvoirRecord, providerFiscalKey, readAvoirRetenue, readProviderFiscal, type ProviderFiscal } from "@/features/payment-requests/lib/avoir-retenue";

const fiscal: ProviderFiscal = { adresse: "Alger", tel: "", rc: "16/00-123", nif: "0001", ai: "" };
const request = (retenue: Parameters<typeof buildAvoirRetenue>[0]["retenue"]) => ({ ref: "1231/2026AS", date: "2026-12-23", beneficiaire: "BAIBA", adresse: "Alger", montant: 90000, retenue });

describe("avoir sur retenue", () => {
  it("n'existe pas sans retenue", () => {
    expect(buildAvoirRetenue(request(null), fiscal)).toBeNull();
  });
  it("reprend exactement le total de la retenue, avec brut, net et coordonnées", () => {
    const lignes = [
      { dossier: "A1", facture: "F1", date: "2026-10-01", montant: 12000.5 },
      { dossier: "A2", facture: "F2", date: "", montant: 7999.5 },
    ];
    const data = buildAvoirRetenue(request({ lignes, motif: "Trop-versé", total: 20000 }), fiscal, "2026-12-24");
    expect(data?.num).toBe("AV-1231/2026AS");
    expect(data?.total).toBe(20000);
    expect(data?.brut).toBe(110000);
    expect(data?.net).toBe(90000);
    expect(data?.fiscal.rc).toBe("16/00-123");
    expect(data?.date).toBe("2026-12-24");
  });
  it("limite le nombre de lignes imprimées et signale les autres", () => {
    const lignes = Array.from({ length: AVOIR_RETENUE_MAX_LINES + 3 }, (_, i) => ({ dossier: `D${i}`, facture: "", date: "", montant: 100 }));
    const data = buildAvoirRetenue(request({ lignes, motif: "", total: lignes.length * 100 }), fiscal);
    expect(data?.lignes).toHaveLength(AVOIR_RETENUE_MAX_LINES);
    expect(data?.masquees).toBe(3);
  });
});

describe("coordonnées fiscales obligatoires", () => {
  it("bloque tant que l'adresse, le RC ou le NIF manquent", () => {
    expect(missingFiscal(null)).toHaveLength(3);
    expect(missingFiscal({ adresse: "Alger", rc: "", nif: "  " })).toEqual(["numéro de registre du commerce (RC)", "NIF"]);
    expect(missingFiscal({ adresse: "Alger", rc: "16/00", nif: "0001" })).toEqual([]);
  });
  it("retrouve un prestataire malgré la casse, les accents et la ponctuation", () => {
    expect(providerFiscalKey("Baïba  Faycal.")).toBe("BAIBA FAYCAL");
    const registry = { "BAIBA FAYCAL": { adresse: "Alger", rc: "16/00", nif: "0001", tel: "0550", ai: "12" } };
    expect(readProviderFiscal(registry, "baiba faycal")?.rc).toBe("16/00");
    expect(readProviderFiscal(registry, "AUTRE")).toBeNull();
    expect(readProviderFiscal("n'importe quoi", "BAIBA")).toBeNull();
  });
});

describe("création automatique de l'avoir", () => {
  it("crée l'avoir AV-<réf> dès qu'il y a une retenue", () => {
    expect(nextAvoirRecord(null, true, "1231/2026AS", "Riad", "2026-12-23")).toEqual({ num: "AV-1231/2026AS", creeLe: "2026-12-23", creePar: "Riad", statut: "a_envoyer", annule: false });
  });
  it("garde le suivi d'envoi quand la retenue est modifiée", () => {
    const existing = { num: "AV-1/2026AS", creeLe: "2026-12-01", creePar: "Riad", statut: "envoye" as const, annule: false };
    expect(nextAvoirRecord(existing, true, "1/2026AS", "Autre", "2026-12-23")).toEqual(existing);
  });
  it("marque l'avoir annulé si la retenue est retirée, sans rien créer s'il n'y en avait pas", () => {
    const existing = { num: "AV-1/2026AS", creeLe: "2026-12-01", creePar: "Riad", statut: "signe" as const, annule: false };
    expect(nextAvoirRecord(existing, false, "1/2026AS", "Riad", "2026-12-23")?.annule).toBe(true);
    expect(nextAvoirRecord(null, false, "1/2026AS", "Riad", "2026-12-23")).toBeNull();
  });
  it("relit l'avoir enregistré sans planter sur une valeur mal formée", () => {
    expect(readAvoirRetenue({ avoirRetenue: { num: "AV-1/2026AS", statut: "bizarre" } })?.statut).toBe("a_envoyer");
    expect(readAvoirRetenue({ avoirRetenue: "x" })).toBeNull();
    expect(readAvoirRetenue(null)).toBeNull();
  });
});
