import { describe, expect, it } from "vitest";
import { feesToStore, summariseFees } from "@/features/statement/lib/bank-fees";

const fee = (date: string, montant: number) => ({ date, montant, key: `${date}-${montant}` });

/** Frais bancaires : enregistrés une seule fois, totaux recalculés à partir du détail. */
describe("frais bancaires du relevé", () => {
  it("n'enregistre que les frais absents de la base", () => {
    const fees = [fee("2026-12-01", 150), fee("2026-12-01", 150), fee("2026-12-02", 20.5)];
    const stored = feesToStore(fees, [{ date: "2026-12-01", montant: 150 }]);
    expect(stored).toHaveLength(2);
    expect(feesToStore(fees, [{ date: "2026-12-01", montant: 150 }, { date: "2026-12-01", montant: 150 }, { date: "2026-12-02", montant: 20.5 }])).toEqual([]);
  });
  it("réimporter le même fichier n'ajoute rien", () => {
    const fees = [fee("2026-11-30", 1000), fee("2026-12-15", 180.25)];
    expect(feesToStore(fees, fees)).toEqual([]);
  });
  it("totaux par mois et général", () => {
    const summary = summariseFees([fee("2026-12-01", 150), fee("2026-12-15", 180.25), fee("2026-11-30", 1000)]);
    expect(summary.count).toBe(3);
    expect(summary.total).toBe(1330.25);
    expect(summary.months).toEqual([
      { month: "2026-12", count: 2, total: 330.25 },
      { month: "2026-11", count: 1, total: 1000 },
    ]);
  });
});
