import { describe, expect, it } from "vitest";
import { alertOf, parseTelecom, statusOf, summarize, type TelecomEntry } from "@/features/telecom/lib/telecom";

const entry = (over: Partial<TelecomEntry>): TelecomEntry => ({ id: "a", operateur: "Ooredoo", ligne: "", periode: "2026-11", montant: 1000, echeance: "", recueLe: "", payeLe: "", commentaire: "", par: "", le: "", ...over });

describe("suivi télécom", () => {
  it("ignore les entrées mal formées", () => {
    expect(parseTelecom("x")).toEqual([]);
    expect(parseTelecom([{ id: "a", operateur: "Djezzy", montant: 1, periode: "2026-11" }, { id: "b", operateur: "Mobilis", montant: 5, periode: "2026-13" }, { id: "c", operateur: "Mobilis", montant: 5, periode: "2026-12", payeLe: "pas une date" }])).toMatchObject([{ id: "c", payeLe: "" }]);
  });
  it("déduit l'état", () => {
    expect(statusOf(entry({}))).toBe("a_recuperer");
    expect(statusOf(entry({ recueLe: "2026-12-01" }))).toBe("a_payer");
    expect(statusOf(entry({ recueLe: "2026-12-01", payeLe: "2026-12-05" }))).toBe("payee");
  });
  it("alerte sur échéance dépassée ou proche, jamais si payée", () => {
    expect(alertOf(entry({ echeance: "2026-12-10" }), "2026-12-20")).toBe("retard");
    expect(alertOf(entry({ echeance: "2026-12-23" }), "2026-12-20")).toBe("proche");
    expect(alertOf(entry({ echeance: "2026-12-30" }), "2026-12-20")).toBeNull();
    expect(alertOf(entry({ echeance: "2026-12-10", payeLe: "2026-12-09" }), "2026-12-20")).toBeNull();
    expect(alertOf(entry({}), "2026-12-20")).toBeNull();
  });
  it("totalise par opérateur et par année", () => {
    const list = [entry({ montant: 1500.5, payeLe: "2026-12-02" }), entry({ id: "b", periode: "2026-12", montant: 800, echeance: "2026-12-10" }), entry({ id: "c", periode: "2025-12", montant: 99, payeLe: "2025-12-30" })];
    const ooredoo = summarize(list, 2026, "2026-12-20").find((item) => item.operateur === "Ooredoo");
    expect(ooredoo).toEqual({ operateur: "Ooredoo", paid: 1500.5, pending: 800, late: 1, lastPayment: "2026-12-02" });
  });
});

import { operatorOf } from "@/features/telecom/lib/telecom";
describe("reconnaissance de l'opérateur", () => {
  it("reconnaît les bénéficiaires et libellés bancaires, pas les virements « Telecompens »", () => {
    expect(operatorOf("ALGERIE TELECOM")).toBe("Algérie Télécom");
    expect(operatorOf("Execution virement électronique en Faveur:  SPA ALGERIE  TELECOM")).toBe("Algérie Télécom");
    expect(operatorOf("MOBILIS")).toBe("Mobilis");
    expect(operatorOf("Ooredoo Algérie")).toBe("Ooredoo");
    expect(operatorOf("Virt Telecompens/donneur d'ordre: CAAT SUCCURSALE SETIF")).toBeNull();
  });
});
