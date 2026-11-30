import { describe, expect, it } from "vitest";
import { proposeMatches, type MatchLine } from "@/features/transfers/lib/matching";

const line = (id: string, montant: number, extra: Partial<MatchLine> = {}): MatchLine => ({ id, date: "2026-11-26", libelle: "VIRT DE SALAIRES", montant, status: "RAPPROCHE", refused: [], claimedBy: null, ...extra });

describe("rapprochement envoi ↔ relevé", () => {
  it("propose la ligne de même montant, sans ambiguïté", () => {
    const result = proposeMatches([{ id: "b1", debit: 10851981 }], [line("l1", 10851981), line("l2", 500)]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ batchId: "b1", ambiguous: false });
    expect(result[0]?.line.id).toBe("l1");
  });

  it("signale une ligne qui convient à deux envois", () => {
    const result = proposeMatches([{ id: "b1", debit: 100 }, { id: "b2", debit: 100 }], [line("l1", 100)]);
    expect(result.every((entry) => entry.ambiguous)).toBe(true);
  });

  it("écarte les envois refusés et les lignes déjà validées pour un autre envoi", () => {
    expect(proposeMatches([{ id: "b1", debit: 100 }], [line("l1", 100, { refused: ["b1"] })])).toHaveLength(0);
    expect(proposeMatches([{ id: "b1", debit: 100 }], [line("l1", 100, { claimedBy: "b9" })])).toHaveLength(0);
    expect(proposeMatches([{ id: "b1", debit: 100 }], [line("l1", 100, { claimedBy: "b1" })])).toHaveLength(1);
  });

  it("accepte l'écart d'un demi-centime mais pas d'un centime", () => {
    expect(proposeMatches([{ id: "b1", debit: 100 }], [line("l1", 100.005)])).toHaveLength(1);
    expect(proposeMatches([{ id: "b1", debit: 100 }], [line("l1", 100.01)])).toHaveLength(0);
  });
});

import { titleTargets } from "@/features/transfers/lib/matching";

describe("titre automatique des lignes du relevé", () => {
  const batch = (id: string, ref: string, debit: number) => ({ id, ref, debit });
  const row = (id: string, montant: number, extra: { libelle?: string; refused?: string[]; claimedBy?: string | null } = {}) => ({ id, montant, libelle: extra.libelle ?? "VIRT DE SALAIRES", refused: extra.refused ?? [], claimedBy: extra.claimedBy ?? null });

  it("remplace le libellé de la banque par le titre de l'envoi", () => {
    expect(titleTargets([batch("b1", "VRMNT_BDG_12", 100)], [row("l1", 100), row("l2", 55)])).toEqual([{ lineId: "l1", batchId: "b1", title: "VRMNT_BDG_12" }]);
  });
  it("ne fait rien si le titre est déjà bon, ou si le cas est ambigu", () => {
    expect(titleTargets([batch("b1", "X", 100)], [row("l1", 100, { libelle: "X" })])).toHaveLength(0);
    expect(titleTargets([batch("b1", "X", 100), batch("b2", "Y", 100)], [row("l1", 100)])).toHaveLength(0);
    expect(titleTargets([batch("b1", "X", 100)], [row("l1", 100), row("l2", 100)])).toHaveLength(0);
  });
  it("respecte les refus", () => {
    expect(titleTargets([batch("b1", "X", 100)], [row("l1", 100, { refused: ["b1"] })])).toHaveLength(0);
  });
});

import { allocatePayment } from "@/features/statement/lib/allocate";

describe("affectation d'un virement aux factures en attente", () => {
  it("solde la plus ancienne d'abord puis enregistre le reste en paiement partiel", () => {
    const result = allocatePayment(
      [
        { id: "b", remaining: 1236661, dateFacture: "2026-11-10" },
        { id: "a", remaining: 400000, dateFacture: "2026-11-04" },
      ],
      618330.5,
    );
    expect(result.allocations).toEqual([
      { id: "a", amount: 400000 },
      { id: "b", amount: 218330.5 },
    ]);
    expect(result.leftover).toBe(0);
  });
  it("renvoie ce qui dépasse les factures en attente", () => {
    expect(allocatePayment([{ id: "a", remaining: 100, dateFacture: null }], 150)).toEqual({ allocations: [{ id: "a", amount: 100 }], leftover: 50 });
  });
  it("ne fait rien sans facture en attente", () => {
    expect(allocatePayment([], 100)).toEqual({ allocations: [], leftover: 100 });
  });
});
