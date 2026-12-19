import { describe, expect, it } from "vitest";
import { isStopped, parsePartnerStops, stopNotice } from "@/features/partners/lib/partner-status";

describe("partenaire arrêté", () => {
  const stops = parsePartnerStops({ MLA: { date: "2026-12-31", motif: "non-renouvellement", par: "Riad", le: "2026-12-19T10:00:00Z" }, X: { date: "n'importe quoi" }, Y: 3 });
  it("ignore les entrées illisibles", () => {
    expect(Object.keys(stops)).toEqual(["MLA"]);
    expect(parsePartnerStops(null)).toEqual({});
    expect(parsePartnerStops([])).toEqual({});
  });
  it("arrêté à partir de la date d'arrêt (incluse)", () => {
    expect(isStopped(stops, "MLA")).toBe(true);
    expect(isStopped(stops, "MLA", "2026-12-30")).toBe(false);
    expect(isStopped(stops, "MLA", "2026-12-31")).toBe(true);
    expect(isStopped(stops, "MLA", "2027-01-10")).toBe(true);
    expect(isStopped(stops, "CAAT")).toBe(false);
  });
  it("message d'information", () => {
    expect(stopNotice("MLA", stops.MLA!)).toBe("Partenaire MLA arrêté depuis le 31/12/2026 (non-renouvellement).");
  });
});
