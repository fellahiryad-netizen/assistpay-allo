import { describe, expect, it } from "vitest";
import { alertOf, parseTelecom, statusOf, summarize, type TelecomEntry } from "@/features/telecom/lib/telecom";

const entry = (over: Partial<TelecomEntry>): TelecomEntry => ({ id: "a", operateur: "Ooredoo", ligne: "", periode: "2026-11", periodeFin: "", montant: 1000, echeance: "", recueLe: "", payeLe: "", commentaire: "", par: "", le: "", ...over });

describe("suivi télécom", () => {
  it("ignore les entrées mal formées", () => {
    expect(parseTelecom("x")).toEqual([]);
    expect(parseTelecom([{ id: "a", operateur: "Orange", montant: 1, periode: "2026-11" }, { id: "b", operateur: "Mobilis", montant: 5, periode: "2026-13" }, { id: "c", operateur: "Mobilis", montant: 5, periode: "2026-12", payeLe: "pas une date" }])).toMatchObject([{ id: "c", payeLe: "" }]);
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
    expect(operatorOf("WATANIYA TELECOM ALGERIE")).toBe("Ooredoo");
    expect(operatorOf("ORASCOM TELECOM ALGERIE")).toBe("Djezzy");
    expect(operatorOf("Virt Telecompens/donneur d'ordre: CAAT SUCCURSALE SETIF")).toBeNull();
  });
});

import { coverage, coversYear, monthsOf } from "@/features/telecom/lib/telecom";
describe("paiement de plusieurs mois", () => {
  it("liste les mois couverts, même à cheval sur deux années", () => {
    expect(monthsOf(entry({ periode: "2026-11" }))).toEqual(["2026-11"]);
    expect(monthsOf(entry({ periode: "2026-11", periodeFin: "2027-02" }))).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(coversYear(entry({ periode: "2026-11", periodeFin: "2027-02" }), 2027)).toBe(true);
    expect(coversYear(entry({ periode: "2026-11", periodeFin: "2027-02" }), 2028)).toBe(false);
  });
  it("colore tous les mois d'un bimestre payé et laisse les autres vides", () => {
    const rows = coverage([entry({ ligne: "Siège", periode: "2026-03", periodeFin: "2026-04", payeLe: "2026-03-05" }), entry({ id: "b", ligne: "Siège", periode: "2026-05", echeance: "2026-05-10" })], 2026, "2026-12-20");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.months.slice(0, 6)).toEqual([null, null, "payee", "payee", "retard", null]);
  });
  it("totalise un paiement multi-mois une seule fois", () => {
    const ooredoo = summarize([entry({ periode: "2026-11", periodeFin: "2026-12", montant: 3000, payeLe: "2026-11-02" })], 2026, "2026-12-20").find((item) => item.operateur === "Ooredoo");
    expect(ooredoo?.paid).toBe(3000);
  });
});

import { natureWithMonths, readDpMonths } from "@/features/telecom/lib/telecom";
describe("mois payés dans la demande de paiement", () => {
  it("ajoute la mention des mois sans la répéter, et la retire si ce n'est plus un opérateur", () => {
    const once = natureWithMonths("Facture internet", { periode: "2026-11", periodeFin: "2027-02" });
    expect(once).toBe("Facture internet – Mois payés : novembre 2026 à février 2027");
    expect(natureWithMonths(once, { periode: "2026-12", periodeFin: "" })).toBe("Facture internet – Mois payés : décembre 2026");
    expect(natureWithMonths(once, null)).toBe("Facture internet");
  });
  it("lit les mois enregistrés de façon tolérante", () => {
    expect(readDpMonths({ telecom: { periode: "2026-11", periodeFin: "2026-10", ligne: "Siège" } })).toEqual({ periode: "2026-11", periodeFin: "", ligne: "Siège" });
    expect(readDpMonths({ telecom: { periode: "n'importe quoi" } })).toBeNull();
    expect(readDpMonths({})).toBeNull();
  });
});
