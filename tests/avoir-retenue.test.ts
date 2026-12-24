import { describe, expect, it } from "vitest";
import {
  AVOIR_RETENUE_MAX_LINES,
  buildAvoirRetenue,
  contenuChanges,
  effectiveContenu,
  missingFiscal,
  nextAvoirRecord,
  providerFiscalKey,
  readAvoirRetenue,
  readProviderFiscal,
  type AvoirContenu,
  type AvoirRetenueRecord,
  type ProviderFiscal,
} from "@/features/payment-requests/lib/avoir-retenue";

const fiscal: ProviderFiscal = { adresse: "Alger", tel: "", rc: "16/00-123", nif: "0001", ai: "" };
const lignes = [
  { dossier: "A1", facture: "F1", date: "2026-10-01", montant: 12000.5 },
  { dossier: "A2", facture: "F2", date: "", montant: 7999.5 },
];
const contenu: AvoirContenu = { num: "AV-1231/2026AS", date: "2026-12-23", lieu: "Alger", prestataire: "BAIBA", fiscal, lignes };
const retenue = { lignes, motif: "note interne", total: 20000 };

describe("avoir sur retenue", () => {
  it("n'existe pas sans ligne", () => {
    expect(buildAvoirRetenue({ ...contenu, lignes: [] }, { ref: "1231/2026AS", montant: 90000, retenue: null })).toBeNull();
  });
  it("le montant est la somme des lignes, avec rappel brut et net quand il égale la retenue", () => {
    const data = buildAvoirRetenue(contenu, { ref: "1231/2026AS", montant: 90000, retenue });
    expect(data?.total).toBe(20000);
    expect(data?.recap).toEqual({ brut: 110000, net: 90000 });
    expect(data?.fiscal.rc).toBe("16/00-123");
    expect(data).not.toHaveProperty("motif");
  });
  it("sans rappel brut/net quand l'avoir a été modifié et ne vaut plus la retenue", () => {
    const edited = { ...contenu, lignes: [{ dossier: "A1", facture: "F1", date: "", montant: 5000 }] };
    expect(buildAvoirRetenue(edited, { ref: "1231/2026AS", montant: 90000, retenue })?.recap).toBeNull();
  });
  it("limite le nombre de lignes imprimées et signale les autres", () => {
    const many = Array.from({ length: AVOIR_RETENUE_MAX_LINES + 3 }, (_, i) => ({ dossier: `D${i}`, facture: "", date: "", montant: 100 }));
    const data = buildAvoirRetenue({ ...contenu, lignes: many }, { ref: "1/2026AS", montant: 1, retenue: null });
    expect(data?.lignes).toHaveLength(AVOIR_RETENUE_MAX_LINES);
    expect(data?.masquees).toBe(3);
    expect(data?.total).toBe(many.length * 100);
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

const record = (over: Partial<AvoirRetenueRecord> = {}): AvoirRetenueRecord => ({ num: "AV-1231/2026AS", creeLe: "2026-12-23", creePar: "Riad", statut: "a_envoyer", annule: false, contenu: null, historique: [], ...over });
const NOW = "2026-12-24T09:00:00.000Z";

describe("création et suivi automatique de l'avoir", () => {
  it("crée l'avoir AV-<réf> dès qu'il y a une retenue", () => {
    expect(nextAvoirRecord(null, true, true, "1231/2026AS", "Riad", "2026-12-23", NOW)).toEqual(record());
  });
  it("garde l'avoir tel quel quand la retenue ne change pas", () => {
    const existing = record({ statut: "envoye", contenu });
    expect(nextAvoirRecord(existing, true, false, "1231/2026AS", "Autre", "2026-12-24", NOW)).toEqual(existing);
  });
  it("repart de la nouvelle retenue et garde la version modifiée dans l'historique", () => {
    const existing = record({ contenu });
    const next = nextAvoirRecord(existing, true, true, "1231/2026AS", "Riad", "2026-12-24", NOW);
    expect(next?.contenu).toBeNull();
    expect(next?.historique).toHaveLength(1);
    expect(next?.historique[0]?.avant).toEqual(contenu);
  });
  it("marque l'avoir annulé si la retenue est retirée, sans rien créer s'il n'y en avait pas", () => {
    expect(nextAvoirRecord(record({ statut: "signe" }), false, true, "1/2026AS", "Riad", "2026-12-24", NOW)?.annule).toBe(true);
    expect(nextAvoirRecord(null, false, false, "1/2026AS", "Riad", "2026-12-24", NOW)).toBeNull();
  });
  it("relit l'avoir et son historique sans planter sur une valeur mal formée", () => {
    expect(readAvoirRetenue({ avoirRetenue: { num: "AV-1/2026AS", statut: "bizarre" } })?.statut).toBe("a_envoyer");
    expect(readAvoirRetenue({ avoirRetenue: "x" })).toBeNull();
    expect(readAvoirRetenue(null)).toBeNull();
    const full = readAvoirRetenue({ avoirRetenue: { num: "AV-1/2026AS", historique: [{ le: NOW, par: "Riad", action: "Modifié", avant: contenu }, { avant: "x" }] } });
    expect(full?.historique).toHaveLength(1);
    expect(full?.historique[0]?.avant.lignes).toHaveLength(2);
  });
});

describe("contenu de l'avoir et modifications", () => {
  const request = { beneficiaire: "BAIBA FAYCAL", adresse: "Alger centre", retenue };
  it("suit la retenue et les coordonnées connues tant qu'il n'a pas été modifié", () => {
    const content = effectiveContenu(record(), request, { ...fiscal, adresse: "" });
    expect(content.lignes).toEqual(lignes);
    expect(content.fiscal.adresse).toBe("Alger centre");
    expect(content.prestataire).toBe("BAIBA FAYCAL");
  });
  it("utilise la version modifiée à la main quand elle existe", () => {
    expect(effectiveContenu(record({ contenu }), request, null)).toEqual(contenu);
  });
  it("liste ce qui a changé, et rien si tout est identique", () => {
    expect(contenuChanges(contenu, contenu)).toEqual([]);
    const edited: AvoirContenu = { ...contenu, num: "AV-9", fiscal: { ...fiscal, nif: "0002" }, lignes: [{ ...lignes[0]!, montant: 1 }] };
    expect(contenuChanges(contenu, edited)).toEqual(["numéro", "NIF", "dossiers et montants"]);
  });
});
