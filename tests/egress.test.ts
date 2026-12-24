import { describe, expect, it } from "vitest";
import { dailyRows, estimateBytes, readSnapshots, withSnapshot } from "@/features/monitoring/lib/egress";

describe("egress estimé", () => {
  it("lit les relevés en ignorant ce qui est mal formé", () => {
    expect(readSnapshots({ snaps: { "2026-12-23": 100, "n'importe": 5, "2026-12-24": -1, "2026-12-22": "x" } })).toEqual({ "2026-12-23": 100 });
    expect(readSnapshots(null)).toEqual({});
  });
  it("calcule les lignes lues par jour à partir des relevés", () => {
    const snaps = { "2026-12-21": 1000, "2026-12-22": 1500, "2026-12-23": 1500, "2026-12-24": 2600 };
    const days = dailyRows(snaps, "2026-12-24", 4);
    expect(days.map((d) => d.rows)).toEqual([0, 500, 0, 1100]);
  });
  it("prend le relevé lui-même quand le compteur a été remis à zéro", () => {
    expect(dailyRows({ "2026-12-23": 5000, "2026-12-24": 300 }, "2026-12-24", 2).map((d) => d.rows)).toEqual([0, 300]);
  });
  it("garde le relevé du jour et seulement les 40 derniers jours", () => {
    let snaps = {};
    for (let i = 1; i <= 45; i += 1) snaps = withSnapshot(snaps, `2026-11-${String(Math.min(i, 30)).padStart(2, "0")}`, i);
    snaps = withSnapshot({ "2026-12-23": 10 }, "2026-12-23", 20);
    expect(snaps).toEqual({ "2026-12-23": 20 });
    expect(Object.keys(withSnapshot(Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`2026-10-${String(i + 1).padStart(2, "0")}`, i])), "2026-12-24", 99))).toHaveLength(40);
  });
  it("estime des octets sans valeur aberrante", () => {
    expect(estimateBytes(1000, 250)).toBe(250000);
    expect(estimateBytes(-5, 250)).toBe(0);
    expect(estimateBytes(10, Number.NaN)).toBe(0);
  });
});
