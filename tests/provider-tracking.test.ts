import { describe, expect, it } from "vitest";
import { monthlyPayments, paymentEvents, providerSummaryText, providerTracks, trackTotals, type TrackInvoice } from "@/features/provider-tracking/lib/tracking";

const inv = (o: Partial<TrackInvoice>): TrackInvoice => ({ id: "x", tiers: "ALI DEPANNAGE", activity: "assistance", numero: "F1", libelle: "", date: "2026-03-01", montant: 100000, reste: 0, reglee: true, payments: [], ...o });
const pay = (date: string, montant: number, ref = ""): TrackInvoice["payments"][number] => ({ date, montant, mode: "Virement", ref });
const TODAY = "2026-12-02";

const data: TrackInvoice[] = [
  inv({ id: "a", numero: "F1", payments: [pay("2026-04-10", 100000, "VIR12")] }),
  inv({ id: "b", numero: "F2", date: "2026-06-01", montant: 50000, payments: [pay("2026-09-15", 50000)] }),
  inv({ id: "c", numero: "F3", date: "2026-10-01", montant: 80000, reste: 80000, reglee: false }),
  inv({ id: "d", numero: "F4", date: "2026-11-20", montant: 30000, reste: 10000, reglee: false, payments: [pay("2026-11-25", 20000)] }),
  inv({ id: "e", tiers: "VITRO BDG", activity: "bdg", numero: "B1", montant: 40000, reste: 40000, reglee: false }),
  inv({ id: "f", tiers: "VITRO BDG", activity: "bdg", numero: "B0", date: "2025-12-01", montant: 20000, payments: [pay("2025-12-20", 20000)] }),
];

describe("suivi des paiements prestataires", () => {
  it("totalise ce qui est débloqué et ce qui est en attente par prestataire", () => {
    const tracks = providerTracks(data, { activity: "", year: 0, q: "" }, TODAY);
    const ali = tracks.find((t) => t.tiers === "ALI DEPANNAGE");
    expect(ali?.paid).toBe(170000);
    expect(ali?.paidCount).toBe(3);
    expect(ali?.due).toBe(90000);
    expect(ali?.dueCount).toBe(2);
  });

  it("donne le dernier paiement et la dernière facture en attente", () => {
    const ali = providerTracks(data, { activity: "", year: 0, q: "" }, TODAY).find((t) => t.tiers === "ALI DEPANNAGE");
    expect(ali?.lastPayment?.numero).toBe("F4");
    expect(ali?.lastPayment?.montant).toBe(20000);
    expect(ali?.lastPending?.numero).toBe("F4");
    expect(ali?.oldestDays).toBe(62);
  });

  it("filtre par activité, par année et par nom", () => {
    expect(providerTracks(data, { activity: "bdg", year: 0, q: "" }, TODAY).map((t) => t.tiers)).toEqual(["VITRO BDG"]);
    const y25 = providerTracks(data, { activity: "", year: 2025, q: "" }, TODAY).find((t) => t.tiers === "VITRO BDG");
    expect(y25?.paid).toBe(20000);
    expect(y25?.due).toBe(0);
    expect(providerTracks(data, { activity: "", year: 0, q: "vitro" }, TODAY)).toHaveLength(1);
  });

  it("trie les paiements du plus récent au plus ancien et totalise", () => {
    expect(paymentEvents(data).map((e) => e.numero).slice(0, 3)).toEqual(["F4", "F2", "F1"]);
    const totals = trackTotals(providerTracks(data, { activity: "", year: 2026, q: "" }, TODAY));
    expect(totals.paid).toBe(170000);
    expect(totals.due).toBe(130000);
    expect(totals.withDue).toBe(2);
  });

  it("répartit les paiements par mois", () => {
    const m = monthlyPayments(paymentEvents(data), 2026, TODAY);
    expect(m).toHaveLength(12);
    expect(m.find((x) => x.key === "2026-09")?.amount).toBe(50000);
    expect(m.find((x) => x.key === "2026-11")?.count).toBe(1);
  });

  it("rédige le résumé à dire au prestataire", () => {
    const ali = providerTracks(data, { activity: "", year: 0, q: "" }, TODAY)[0];
    const text = ali ? providerSummaryText(ali, "toutes années") : "";
    expect(text).toContain("Débloqué");
    expect(text).toContain("Dernier paiement");
    expect(text).toContain("En attente");
  });
});

describe("résumé par mois", () => {
  it("regroupe par mois, place le mois inconnu à la fin et donne le total global", async () => {
    const { monthlySummary } = await import("@/features/provider-tracking/lib/tracking");
    const list: TrackInvoice[] = [
      inv({ id: "1", payments: [pay("2026-03-05", 1000)] }),
      inv({ id: "2", payments: [pay("2026-03-20", 500)] }),
      inv({ id: "3", payments: [{ date: "", month: "2026-08", approx: true, montant: 700, mode: "", ref: "" }] }),
      inv({ id: "4", payments: [{ date: "", montant: 300, mode: "", ref: "" }] }),
    ];
    const s = monthlySummary(paymentEvents(list));
    expect(s.rows.map((r) => r.key)).toEqual(["2026-03", "2026-08", "inconnu"]);
    expect(s.rows[0]).toMatchObject({ count: 2, amount: 1500 });
    expect(s.rows[1]?.approx).toBe(1);
    expect(s.total).toMatchObject({ count: 4, amount: 2500, invoices: 4, due: 0 });
  });
  it("compte un paiement au mois déduit dans le filtre par année", () => {
    const list = [inv({ id: "9", payments: [{ date: "", month: "2026-08", approx: true, montant: 700, mode: "", ref: "" }] })];
    expect(paymentEvents(list, { activity: "", year: 2026 })).toHaveLength(1);
    expect(paymentEvents(list, { activity: "", year: 2025 })).toHaveLength(0);
  });
});

describe("tableau par mois avec les factures en attente", () => {
  it("ajoute le dernier paiement du mois et le reste en attente par mois de facture", async () => {
    const { monthlySummary } = await import("@/features/provider-tracking/lib/tracking");
    const list: TrackInvoice[] = [
      inv({ id: "1", numero: "F1", payments: [pay("2026-09-05", 1000)] }),
      inv({ id: "2", numero: "F2", payments: [pay("2026-09-25", 500)] }),
      inv({ id: "3", numero: "F3", date: "2026-11-15", montant: 800, reste: 800, reglee: false }),
    ];
    const pending = list.filter((i) => !i.reglee);
    const s = monthlySummary(paymentEvents(list), pending);
    expect(s.rows.map((r) => r.key)).toEqual(["2026-09", "2026-11"]);
    expect(s.rows[0]?.last?.numero).toBe("F2");
    expect(s.rows[1]).toMatchObject({ due: 800, dueCount: 1, count: 0 });
    expect(s.total).toMatchObject({ amount: 1500, due: 800, dueCount: 1 });
  });
});

describe("virements du relevé bancaire", () => {
  it("retrouve un prestataire malgré l'ordre des mots et « PARE BRISE »", async () => {
    const { matchBankToProviders } = await import("@/features/provider-tracking/lib/tracking");
    const lines = [
      { id: "1", date: "2026-08-06", montant: 1679620, libelle: "Virement faveur :CHEBOUT PARE BRISE" },
      { id: "2", date: "2026-09-08", montant: 6856800, libelle: "Execution virement RTGS AGBONLINE en Faveur:  PARE BRISE CHEBOUT" },
      { id: "3", date: "2026-09-09", montant: 100, libelle: "Execution virement électronique en Faveur:  AUTRE PERSONNE" },
    ];
    const m = matchBankToProviders(["CHEBOUT PAREBRISE", "OUNES SEGHIR"], lines);
    expect(m.get("CHEBOUT PAREBRISE")?.map((l) => l.id)).toEqual(["1", "2"]);
    expect(m.has("OUNES SEGHIR")).toBe(false);
  });
  it("ne rattache le virement qu'au prestataire dont le nom y figure en entier, et ajoute la banque au tableau par mois", async () => {
    const { matchBankToProviders, monthlySummary } = await import("@/features/provider-tracking/lib/tracking");
    const line = { id: "9", date: "2026-10-01", montant: 3308500, libelle: "Execution virement RTGS en Faveur: OUNES SEGHIR" };
    const m = matchBankToProviders(["OUNES SEGHIR AUTO", "OUNES SEGHIR"], [line]);
    expect(m.get("OUNES SEGHIR")).toHaveLength(1);
    const s = monthlySummary([], [], [line]);
    expect(m.has("OUNES SEGHIR AUTO")).toBe(false);
    expect(s.rows[0]).toMatchObject({ key: "2026-10", bank: 3308500, bankCount: 1 });
    expect(s.total.bank).toBe(3308500);
  });
});

describe("analyse du tableau de bord", () => {
  const inv = (id: string, date: string, reste: number): never => ({ id, tiers: "X", activity: "assistance", numero: id, libelle: "", date, montant: reste, reste, reglee: false, payments: [] }) as never;
  it("range le reste à payer par ancienneté, les factures sans date à part", async () => {
    const { ageingBuckets } = await import("@/features/provider-tracking/lib/analytics");
    const b = ageingBuckets([inv("a", "2026-11-20", 100), inv("b", "2026-10-01", 200), inv("c", "2026-01-01", 300), inv("d", "", 50)], "2026-12-02");
    expect(b.map((x) => x.amount)).toEqual([100, 0, 200, 0, 300, 50]);
    expect(b.reduce((s, x) => s + x.count, 0)).toBe(4);
  });
  it("calcule la concentration cumulée des prestataires les plus payés", async () => {
    const { paretoPaid } = await import("@/features/provider-tracking/lib/analytics");
    const t = (tiers: string, paid: number): never => ({ tiers, paid }) as never;
    const p = paretoPaid([t("A", 600), t("B", 300), t("C", 100), t("D", 0)], 2);
    expect(p.rows.map((r) => r.share)).toEqual([60, 30]);
    expect(p.topShare).toBe(90);
    expect(p.total).toBe(1000);
  });
});

describe("rapprochement strict et noms", () => {
  const line = (libelle: string): never => ({ id: "x", date: "2026-01-01", montant: 1, libelle }) as never;
  it("ne confond pas des noms qui se ressemblent", async () => {
    const { matchBankToProviders } = await import("@/features/provider-tracking/lib/tracking");
    const m = (prov: string[], benef: string): boolean => matchBankToProviders(prov, [line(`virement en Faveur: ${benef}`)]).size > 0;
    expect(m(["ALI MOHAMED"], "BENALI MOHAMED")).toBe(false);
    expect(m(["SARL AUTO SERVICE"], "AUTOSERVICE EXPRESS TRANSPORT")).toBe(false);
    expect(m(["MEBARKI"], "HAMOUDI MEBARKI")).toBe(false);
    expect(m(["TRANS 2000 ALGER"], "TRANS ALGER")).toBe(false);
    expect(m(["CHEBOUT PAREBRISE"], "PARE BRISE CHEBOUT")).toBe(true);
    expect(m(["SARL OUNES SEGHIR"], "OUNES SEGHIR")).toBe(true);
  });
  it("regroupe les graphies d'un même prestataire", async () => {
    const { canonicalNames } = await import("@/features/provider-tracking/lib/tracking");
    const c = canonicalNames(["BOUAFIA  MOHAMED", "BOUAFIA Mohamed", "BOUAFIA MOHAMED", "BOUAFIA MOHAMED", "AUTRE"]);
    expect(new Set([c.get("BOUAFIA  MOHAMED"), c.get("BOUAFIA Mohamed"), c.get("BOUAFIA MOHAMED")])).toEqual(new Set(["BOUAFIA MOHAMED"]));
    expect(c.get("AUTRE")).toBe("AUTRE");
  });
});

describe("rapprochement par montant", () => {
  const l = (id: string, montant: number): never => ({ id, date: "2026-03-01", montant, libelle: "" }) as never;
  it("rattache un virement au seul prestataire qui a un paiement de ce montant", async () => {
    const { matchBankByAmount, paymentAmounts } = await import("@/features/provider-tracking/lib/tracking");
    const pay = (montant: number, ref = "", date = ""): never => ({ montant, ref, date, mode: "", }) as never;
    const a = { name: "A", amounts: paymentAmounts([pay(100000, "L1", "2026-03-01"), pay(50000, "L1", "2026-03-01")]) };
    const b = { name: "B", amounts: paymentAmounts([pay(77000), pay(30000)]) };
    const m = matchBankByAmount([a, b], [l("1", 150000), l("2", 77000), l("3", 6000), l("4", 100000)]);
    expect(m.get("A")?.map((x) => x.id)).toEqual(["1", "4"]);
    expect(m.get("B")?.map((x) => x.id)).toEqual(["2"]);
    expect(m.get("A")?.[0]?.byAmount).toBe(true);
  });
  it("laisse de côté un montant partagé par deux prestataires", async () => {
    const { matchBankByAmount } = await import("@/features/provider-tracking/lib/tracking");
    const m = matchBankByAmount([{ name: "A", amounts: [40000] }, { name: "B", amounts: [40000] }], [l("1", 40000)]);
    expect(m.size).toBe(0);
  });
});

describe("virements des fichiers de virements", () => {
  it("rattache les virements par nom et ville, mois par mois", async () => {
    const { matchTransfersToProviders, monthlySummary } = await import("@/features/provider-tracking/lib/tracking");
    const mk = (id: string, month: string, montant: number, compte: string, nom: string, ville: string) => ({ id, month, montant, ref: "r", activity: "assistance" as const, compte, ville, nom });
    const items = [
      mk("1", "2026-02", 100000, "0043261249", "MESSAOUDI HOUSSEM EDDINE", "ALGER"),
      mk("2", "2026-02", 100000, "0043261249", "MESSAOUDI HOUSSEM EDDINE", "ALGER"),
      mk("3", "2026-03", 50000, "0099999999", "MESSAOUDI HOUSSEM EDDINE", "ORAN"),
      mk("4", "2026-03", 70000, "0011111111", "AUTRE PERSONNE", "ALGER"),
    ];
    const m = matchTransfersToProviders(["MESSAOUDI HOUSSEM EDDINE (ALGER)", "MESSAOUDI HOUSSEM EDDINE (ORAN)"], items);
    expect(m.get("MESSAOUDI HOUSSEM EDDINE (ALGER)")?.map((x) => x.id)).toEqual(["1", "2"]);
    expect(m.get("MESSAOUDI HOUSSEM EDDINE (ORAN)")?.map((x) => x.id)).toEqual(["3"]);
    const s = monthlySummary([], [], [], m.get("MESSAOUDI HOUSSEM EDDINE (ALGER)") ?? []);
    expect(s.rows[0]).toMatchObject({ key: "2026-02", transfer: 200000, transferCount: 2 });
    expect(s.total).toMatchObject({ transfer: 200000, transferCount: 2 });
  });
  it("ne rattache pas un prestataire sans ville si deux comptes différents correspondent", async () => {
    const { matchTransfersToProviders } = await import("@/features/provider-tracking/lib/tracking");
    const mk = (id: string, compte: string) => ({ id, month: "2026-01", montant: 10, ref: "r", activity: "bdg" as const, compte, ville: "ALGER", nom: "DUPONT PAUL" });
    expect(matchTransfersToProviders(["DUPONT PAUL"], [mk("1", "A"), mk("2", "B")]).size).toBe(0);
    expect(matchTransfersToProviders(["DUPONT PAUL"], [mk("1", "A"), mk("2", "A")]).get("DUPONT PAUL")).toHaveLength(2);
  });
});
