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
