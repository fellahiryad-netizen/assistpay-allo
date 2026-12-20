import { describe, expect, it } from "vitest";
import { monthGrid, monthsBetween, monthsFromText, natureWithMonths, operatorOf, readDpMonths, summarize, waitingDays, type TelecomItem } from "@/features/telecom/lib/telecom";

const item = (over: Partial<TelecomItem>): TelecomItem => ({ id: "a", source: "Facture fournisseur", href: "/factures/a", operateur: "Mobilis", ref: "", libelle: "", montant: 1000, months: [], monthsFrom: "libelle", dateFacture: "", payeLe: "", paye: false, ...over });

describe("reconnaissance de l'opérateur", () => {
  it("reconnaît les bénéficiaires et libellés, pas les virements « Telecompens »", () => {
    expect(operatorOf("ALGERIE TELECOM")).toBe("Algérie Télécom");
    expect(operatorOf("Algerie telecome")).toBe("Algérie Télécom");
    expect(operatorOf("SPA ALGERIE TELECOME")).toBe("Algérie Télécom");
    expect(operatorOf("ATM Mobilis")).toBe("Mobilis");
    expect(operatorOf("WATANIYA TELECOM ALGERIE")).toBe("Ooredoo");
    expect(operatorOf("Ooredoo Algérie")).toBe("Ooredoo");
    expect(operatorOf("ORASCOM TELECOM ALGERIE")).toBe("Djezzy");
    expect(operatorOf("Virt Telecompens/donneur d'ordre: CAAT SUCCURSALE SETIF")).toBeNull();
    expect(operatorOf("FELLAHI RIAD")).toBeNull();
  });
});

describe("mois lus dans les libellés réels", () => {
  it("lit bimestres et mois isolés, avec ou sans année écrite", () => {
    expect(monthsFromText("PAIEMENT JUILLET / AOUT2026", 2000)).toEqual(["2026-07", "2026-08"]);
    expect(monthsFromText("Mensualité Mars Avril 2025", 2000)).toEqual(["2025-03", "2025-04"]);
    expect(monthsFromText("Paiement de facture MAI & JUIN 2025", 2000)).toEqual(["2025-05", "2025-06"]);
    expect(monthsFromText("PAIEMENT FACT BIMENSUELLE SEP+OCT 2023", 2000)).toEqual(["2023-09", "2023-10"]);
    expect(monthsFromText("mensualité janvier fev", 2025)).toEqual(["2025-01", "2025-02"]);
    expect(monthsFromText("TELE JANV FEV 2023", 2000)).toEqual(["2023-01", "2023-02"]);
    expect(monthsFromText("Règlement de facture prestataire", 2026)).toEqual([]);
  });
  it("lit un paiement annuel et une avance « jusqu'à décembre »", () => {
    expect(monthsFromText("Paiement annuel des sim ooredoo 8 sim", 2026)).toHaveLength(12);
    expect(monthsFromText("Paiement annuel des sim ooredoo 8 sim", 2026)[0]).toBe("2026-01");
    expect(monthsFromText("Paiement avance 8 numero annuelle", 2025).at(-1)).toBe("2025-12");
    expect(monthsFromText("Paiement des 3 lignes avance jusqu a decembre 2026", 2026)).toHaveLength(12);
    expect(monthsFromText("avance jusqu'à décembre 2026", 2026, 5)).toEqual(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  });
  it("liste les mois entre deux bornes, même à cheval sur deux années", () => {
    expect(monthsBetween("2026-11", "")).toEqual(["2026-11"]);
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("récapitulatif", () => {
  const today = "2026-12-20";
  const list = [
    item({ months: ["2026-07", "2026-08"], paye: true, payeLe: "2026-11-09", montant: 310893.45 }),
    item({ id: "b", months: ["2026-11"], dateFacture: "2026-11-30", montant: 800 }),
    item({ id: "c", operateur: "Ooredoo", months: ["2026-12"], paye: true, payeLe: "2026-12-05", montant: 500 }),
  ];
  it("colore tous les mois d'un bimestre payé, marque les mois sans rien, laisse le futur vide", () => {
    const grid = monthGrid(list, "Mobilis", 2026, today);
    expect(grid.slice(0, 12)).toEqual(["manque", "manque", "manque", "manque", "manque", "manque", "payee", "payee", "manque", "manque", "a_payer", "manque"]);
    expect(monthGrid(list, "Mobilis", 2027, today).every((state) => state === null)).toBe(true);
  });
  it("totalise payé et en attente, liste les mois manquants, compte un bimestre une fois", () => {
    const mobilis = summarize(list, 2026, today).find((entry) => entry.operateur === "Mobilis");
    expect(mobilis).toMatchObject({ paid: 310893.45, pending: 800, pendingCount: 1, lastPayment: "2026-11-09" });
    expect(mobilis?.missing).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-09", "2026-10", "2026-12"]);
  });
  it("compte les jours d'attente d'une facture non payée seulement", () => {
    expect(waitingDays(item({ dateFacture: "2026-12-01" }), today)).toBe(19);
    expect(waitingDays(item({ dateFacture: "2026-12-01", paye: true }), today)).toBe(0);
  });
});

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
