import { describe, expect, it } from "vitest";
import { dailySeries, formatBytes, percentOf } from "@/features/monitoring/lib/monitoring";

describe("monitoring", () => {
  it("écrit les tailles en français", () => {
    expect(formatBytes(512)).toBe("512 o");
    expect(formatBytes(1536)).toBe("1,5 Ko");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5 Mo");
    expect(formatBytes(-1)).toBe("—");
  });
  it("complète les jours sans action par zéro, jusqu'à aujourd'hui", () => {
    const series = dailySeries([{ day: "2026-12-01", count: 4 }, { day: "2026-11-29", count: 2 }], "2026-12-01", 4);
    expect(series).toEqual([
      { day: "2026-11-28", count: 0 },
      { day: "2026-11-29", count: 2 },
      { day: "2026-11-30", count: 0 },
      { day: "2026-12-01", count: 4 },
    ]);
  });
  it("borne les pourcentages", () => {
    expect(percentOf(50, 200)).toBe(25);
    expect(percentOf(500, 200)).toBe(100);
    expect(percentOf(5, 0)).toBe(0);
  });
});
