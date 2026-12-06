import { describe, expect, it } from "vitest";
import { canAutoDouble, canAutoTransfer, explainTransfer } from "@/features/statement/lib/auto-rapprochement";
import type { DoubleEntryCase, TransferReconciliation } from "@/features/statement/types/double-entry";

const batch = { id: "b1", ref: "VIR-1", produit: "Assistance", mois: "Octobre", annee: 2026, nb: 2 };
const transfer = (over: Partial<TransferReconciliation>): TransferReconciliation => ({
  lineId: "l1", date: "2026-11-02", libelle: "VIR", montant: 300, batch,
  beneficiaries: [
    { nom: "A", montant: 100, count: 1, invoices: [{ id: "i1", label: "F1", montant: 100 }], otherCandidates: 0 },
    { nom: "B", montant: 200, count: 1, invoices: [{ id: "i2", label: "F2", montant: 200 }], otherCandidates: 0 },
  ],
  existing: [], ...over,
});
const row = (id: string, montant: number) => ({ id, date: "2026-10-30", label: id, montant, montantGlobal: null });
const dbl = (over: Partial<Extract<DoubleEntryCase, { kind: "global" }>>): DoubleEntryCase => ({
  kind: "global", global: row("g", 300), candidates: [row("a", 100), row("b", 200), row("c", 50)], preselected: ["a", "b"], exact: true, transferRef: "VIR-1", unmatched: [], ...over,
});

describe("rapprochement automatique", () => {
  it("rapproche seul un envoi entièrement retrouvé", () => {
    expect(canAutoTransfer(transfer({}))).toBe(true);
  });
  it("laisse à l'examen un envoi dont un prestataire manque, ou déjà saisi au Débit", () => {
    const missing = transfer({ beneficiaries: [{ nom: "A", montant: 300, count: 1, invoices: [], otherCandidates: 0 }] });
    expect(canAutoTransfer(missing)).toBe(false);
    expect(explainTransfer(missing)).toContain("A");
    expect(canAutoTransfer(transfer({ existing: [{ id: "x", label: "x", montant: 300, date: null }] }))).toBe(false);
  });
  it("rattache un global dont les lignes retrouvées via l'envoi totalisent le montant", () => {
    expect(canAutoDouble(dbl({}))).toBe(true);
    expect(canAutoDouble(dbl({ preselected: ["a"] }))).toBe(false);
    expect(canAutoDouble(dbl({ transferRef: null }))).toBe(false);
  });
});

import { coveredByBatch, isInLot, lotRefs, partsCount } from "@/features/statement/lib/fractional";

describe("paiements en plusieurs envois", () => {
  it("reconnaît n parts égales, à 1 DA près", () => {
    expect(partsCount(1085900, 542950)).toBe(2);
    expect(partsCount(2413751.5, 804583.84)).toBe(3);
    expect(partsCount(301578, 301578)).toBe(1);
    expect(partsCount(1000000, 333333.33)).toBe(3);
    expect(partsCount(1500, 1000)).toBeNull();
  });
  it("lit les lots d'une facture", () => {
    expect(lotRefs("sept-01-2026 + sept2026")).toEqual(["sept-01-2026", "sept2026"]);
    expect(isInLot("Aout03 + aout04", "AOUT04")).toBe(true);
    expect(isInLot(undefined, "sept04")).toBe(false);
  });
  it("une facture payée en deux envois ne compte que sa part dans l'envoi", () => {
    const beneficiaries = [{ nom: "MESSAOUDI HOUSSEM EDDINE", montant: 856182.25 }, { nom: "ACHOURI SOFIANE", montant: 931435 }];
    expect(coveredByBatch({ tiers: "MESSAOUDI HOUSSAMEDDINE (alger)", montant: 1712364.5 }, beneficiaries)).toBe(856182.25);
    expect(coveredByBatch({ tiers: "ACHOURI SOFIANE", montant: 931435 }, beneficiaries)).toBe(931435);
    expect(coveredByBatch({ tiers: "AUTRE PRESTATAIRE", montant: 500 }, beneficiaries)).toBe(500);
  });
  it("un global se rattache seul quand les parts couvrent exactement le montant", () => {
    const half = { id: "a", date: null, label: "a", montant: 200, montantGlobal: null, part: 100 };
    const full = { id: "b", date: null, label: "b", montant: 50, montantGlobal: null };
    const item = { kind: "global" as const, global: { id: "g", date: null, label: "g", montant: 150, montantGlobal: null }, candidates: [half, full], preselected: ["a", "b"], exact: false, transferRef: "VIR-1", unmatched: [] };
    expect(canAutoDouble(item)).toBe(true);
    expect(canAutoDouble({ ...item, preselected: ["a"] })).toBe(false);
  });
});
