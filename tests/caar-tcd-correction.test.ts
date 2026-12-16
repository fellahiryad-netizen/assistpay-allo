import { describe, expect, it } from "vitest";
import { applyTcdCorrection, totalsFromTcd } from "@/features/caar/lib/tcd-correction";

const meta = { le: "2026-12-16T10:00:00.000Z", nom: "Riad FELLAHI", par: "u1", motif: "ligne de total retirée" };
describe("correction du TCD d'une production", () => {
  it("retire une ligne, recalcule les totaux et garde l'historique", () => {
    const payload = { tcd: [["TOTAL", 0, 1000], ["502", 10, 200], ["503", 5, 300]], tot: { prime: 1500 }, rates: { allo: 0.47, av: 0.9, tva: 0.19 }, checks: [{ label: "Prime nette", declared: 500, ours: 1500, src: "x" }] };
    const result = applyTcdCorrection(payload, [{ ag: "502", prime: 200 }, { ag: "503", prime: 300 }], meta);
    expect(result?.tcd).toEqual([["502", 10, 200], ["503", 5, 300]]);
    expect(result?.tot).toEqual({ n: 15, prime: 500, allo: 235, av: 211.5, tva: 40.19, ttc: 251.69 });
    expect((result?.checks as Array<{ ours: number }>)[0]?.ours).toBe(500);
    const history = result?.history as Array<{ type: string; motif: string; tcd: unknown[] }>;
    expect(history).toHaveLength(1);
    expect(history[0]?.type).toBe("tcd");
    expect(history[0]?.motif).toBe("ligne de total retirée");
    expect(history[0]?.tcd).toHaveLength(3);
  });
  it("conserve le nombre de polices d'une agence et met 0 pour une agence ajoutée", () => {
    const payload = { tcd: [["502", 10, 200]], tot: {} };
    const result = applyTcdCorrection(payload, [{ ag: "502", prime: 250 }, { ag: "75705", prime: 44720 }], meta);
    expect(result?.tcd).toEqual([["502", 10, 250], ["75705", 0, 44720]]);
  });
  it("ne fait rien si le TCD est identique", () => {
    const payload = { tcd: [["502", 10, 200]], tot: {} };
    expect(applyTcdCorrection(payload, [{ ag: "502", prime: 200 }], meta)).toBeNull();
  });
  it("calcule les totaux avec les mêmes taux et arrondis que le contrôle", () => {
    expect(totalsFromTcd([["a", 1, 6878320.42]], { allo: 0.47, av: 0.9, tva: 0.19 })).toEqual({ n: 1, prime: 6878320.42, allo: 3232810.6, av: 2909529.54, tva: 552810.61, ttc: 3462340.15 });
  });
});
