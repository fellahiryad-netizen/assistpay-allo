import { describe, expect, it } from "vitest";
import { findDuplicates, type DuplicateCandidate } from "@/features/invoices/lib/duplicates";

const c = (o: Partial<DuplicateCandidate> & { id: string }): DuplicateCandidate => ({ numero: "", tiers: "MERABET FOUAD", libelle: "", montant: 100, status: "EN_ATTENTE", dateFacture: "", dateOperation: "", origine: "", creeLe: "2026-11-01", ...o });

describe("doublons de factures fournisseurs", () => {
  it("rapproche deux factures de même numéro et même prestataire (casse et espaces ignorés)", () => {
    const g = findDuplicates([c({ id: "a", numero: "FACT00726/2026", montant: 2697492.05 }), c({ id: "b", numero: "fact00726/2026 ", tiers: "Merabet  Fouad", montant: 4134202.55 }), c({ id: "z", numero: "FACT00727/2026" })]);
    expect(g).toHaveLength(1);
    expect(g[0]?.kind).toBe("numero");
    expect(g[0]?.items.map((i) => i.id).sort()).toEqual(["a", "b"]);
  });
  it("ne mélange pas deux prestataires qui ont le même numéro", () => {
    expect(findDuplicates([c({ id: "a", numero: "001" }), c({ id: "b", numero: "001", tiers: "AUTRE" })])).toHaveLength(0);
  });
  it("trouve le même montant à la même date, sans repasser sur les factures déjà groupées", () => {
    const g = findDuplicates([c({ id: "a", dateFacture: "2026-05-01", montant: 500 }), c({ id: "b", dateFacture: "2026-05-01", montant: 500 }), c({ id: "x", numero: "N1", dateFacture: "2026-05-01", montant: 500 }), c({ id: "y", numero: "N1", dateFacture: "2026-05-01", montant: 500 })]);
    expect(g.map((x) => x.kind).sort()).toEqual(["montant", "numero"]);
  });
  it("ignore les factures annulées, sans date ou sans montant, et propose la seule réglée", () => {
    expect(findDuplicates([c({ id: "a", numero: "N", status: "ANNULE" }), c({ id: "b", numero: "N" })])).toHaveLength(0);
    expect(findDuplicates([c({ id: "a", montant: 0, dateFacture: "2026-01-01" }), c({ id: "b", montant: 0, dateFacture: "2026-01-01" })])).toHaveLength(0);
    const g = findDuplicates([c({ id: "a", numero: "N", status: "REGLE" }), c({ id: "b", numero: "N" })]);
    expect(g[0]?.keepId).toBe("a");
  });
});

describe("classement des fournisseurs par création de la demande", () => {
  it("place en premier le fournisseur dont la demande est la plus récente", async () => {
    const { classify } = await import("@/features/invoices/lib/classification");
    const row = (tiers: string, creeLe: string): never => ({ status: "EN_ATTENTE", categorie: "", tiers, dateFacture: "2026-11-01", dateOperation: null, montant: 10, creeLe }) as never;
    const res = classify([row("ALPHA", "2026-11-01T10:00:00Z"), row("ZETA", "2026-12-02T08:00:00Z"), row("BETA", "2026-11-20T08:00:00Z")], { sens: "DEBIT", status: undefined, p: undefined, mois: "tous", useDefaultMonth: false, currentMonth: "2026-12", groups: {} } as never);
    expect(res.groups.slice(1).map((g) => g.label)).toEqual(["ZETA", "BETA", "ALPHA"]);
  });
});

describe("doublons : faux positifs écartés", () => {
  it("ne rapproche pas deux factures de numéros différents, même montant et même date", () => {
    expect(findDuplicates([c({ id: "a", numero: "0001628", dateFacture: "2026-11-30", montant: 178500, status: "REGLE" }), c({ id: "b", numero: "0001629", dateFacture: "2026-11-30", montant: 178500, status: "REGLE" })])).toHaveLength(0);
  });
  it("rapproche un numéro et son complément (« comp »)", () => {
    const g = findDuplicates([c({ id: "a", numero: "BDG00308/2026", dateFacture: "2026-11-15", montant: 5059975 }), c({ id: "b", numero: "BDG00308/2026 comp", dateFacture: "2026-11-15", montant: 5059975 })]);
    expect(g).toHaveLength(1);
    expect(g[0]?.urgent).toBe(true);
  });
  it("ignore les prestataires sans nom et les groupes écartés", () => {
    expect(findDuplicates([c({ id: "a", tiers: "", dateFacture: "2026-01-01" }), c({ id: "b", tiers: " ", dateFacture: "2026-01-01" })])).toHaveLength(0);
    const all = findDuplicates([c({ id: "a", numero: "N" }), c({ id: "b", numero: "N" })]);
    expect(findDuplicates([c({ id: "a", numero: "N" }), c({ id: "b", numero: "N" })], new Set([all[0]?.key ?? ""]))).toHaveLength(0);
  });
  it("signale « complément » et « non urgent » quand tout est réglé avec des montants différents", () => {
    const g = findDuplicates([c({ id: "a", numero: "N", montant: 10, status: "REGLE" }), c({ id: "b", numero: "N", montant: 20, status: "REGLE" })]);
    expect(g[0]).toMatchObject({ complement: true, urgent: false });
  });
});
