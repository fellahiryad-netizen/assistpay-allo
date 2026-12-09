import { describe, expect, it } from "vitest";
import type { BillingRow } from "@/features/billing/config";
import { nextCaatBdgNumbers, nextClientNumber, nextGamAbNumber, nextTrustBdgNumbers, periodLabel } from "@/features/billing/services/billing-calc";

describe("numérotation des factures", () => {
  it("continue la série CAAT BDG (débours puis frais)", () => {
    const [deb, fra] = nextCaatBdgNumbers(2026, ["CAAT 26-117BDG", "CAAT 26-118BDG", "CAAT 26-155&156BDG"]);
    expect(deb).toBe("CAAT 26-000157BDG");
    expect(fra).toBe("CAAT 26-000158BDG");
  });

  it("repart de 1 sans historique", () => {
    expect(nextCaatBdgNumbers(2026, [])[0]).toBe("CAAT 26-000001BDG");
    expect(nextGamAbNumber(2026, [])).toBe("000001-2026 AB");
    expect(nextTrustBdgNumbers(2026, [])[0]).toBe("TRUST 000001-2026 BDG");
  });

  it("incrémente les numéros TRUST et GAM", () => {
    expect(nextTrustBdgNumbers(2026, ["TRUST 000012-2026 BDG"])).toEqual(["TRUST 000013-2026 BDG", "TRUST 000014-2026 BDG"]);
    expect(nextGamAbNumber(2026, ["AB 018-2026"])).toBe("000019-2026 AB");
  });

  it("incrémente le numéro client", () => {
    expect(nextClientNumber("GAM 26-", 2026, ["GAM 26-000056"])).toBe("GAM 26-000057");
  });

  it("met la période en lettres", () => {
    expect(periodLabel("2026-09")).toBe("SEPTEMBRE 2026");
    expect(periodLabel("")).toBe("");
  });
});

describe("contrôle des frais de gestion BDG", () => {
  it("55 dossiers × 800 DA HT donnent 44 000 HT, 52 360 TTC, sans alerte", async () => {
    const { computeBilling, bdgWarnings } = await import("@/features/billing/services/billing-calc");
    const draft = { preset: "c_bdg", bdgType: "pair" as const, rows: [{ ag: "A", nb: "55", mt: "1 989 570,00" }] };
    expect(computeBilling(draft).totals.fra).toMatchObject({ ht: 44000, ttc: 52360 });
    expect(bdgWarnings(draft)).toEqual([]);
  });
  it("signale en alerte un frais par dossier anormal (TVA collée à la place de 800)", async () => {
    const { bdgWarnings } = await import("@/features/billing/services/billing-calc");
    const w = bdgWarnings({ preset: "c_bdg", bdgType: "pair", rows: [{ ag: "AGA BOUREZG", nb: "2", mt: "45650", pu: "8673,5" }] });
    expect(w.some((x) => /frais par dossier/.test(x.text))).toBe(true);
  });
  it("signale des frais supérieurs aux débours et un nombre de dossiers manquant", async () => {
    const { bdgWarnings } = await import("@/features/billing/services/billing-calc");
    const w = bdgWarnings({ preset: "c_bdg", bdgType: "pair", rows: [{ ag: "X", nb: "10", mt: "1000" }, { ag: "Y", nb: "", mt: "2000" }] });
    expect(w.some((x) => /supérieurs aux débours/.test(x.text) && x.row === null)).toBe(true);
    expect(w.some((x) => /manquant/.test(x.text))).toBe(true);
  });
});

describe("frais et débours saisis à part (BDG)", () => {
  it("nombre de dossiers saisi : ×800 HT puis TVA et TTC, débours à part", async () => {
    const { computeBilling, bdgWarnings } = await import("@/features/billing/services/billing-calc");
    const draft = { preset: "c_bdg", bdgType: "pair" as const, rows: [{ ag: "A", nb: "10", mt: "1000" }], details: { fraisNb: "55", deboursHT: "1 989 570,00" } };
    const t = computeBilling(draft).totals;
    expect(t.fra).toMatchObject({ ht: 44000, ttc: 52360 });
    expect(t.deb).toMatchObject({ ht: 1989570, ttc: 2367588.3 });
    expect(t.ttc).toBeCloseTo(2419948.3, 2);
    expect(bdgWarnings(draft)).toEqual([]);
  });
  it("alerte quand les frais saisis dépassent les débours", async () => {
    const { bdgWarnings } = await import("@/features/billing/services/billing-calc");
    const w = bdgWarnings({ preset: "c_bdg", bdgType: "pair", rows: [{ ag: "A", nb: "1", mt: "1000" }], details: { fraisNb: "55", deboursHT: "1000" } });
    expect(w.some((x) => /supérieurs aux débours/.test(x.text))).toBe(true);
  });
});

describe("modification d'une facture BDG scindée", () => {
  it("55 dossiers : 44 000 HT, 52 360 TTC ; total avec les débours", async () => {
    const { bdgSplitAmounts, bdgSplitProblem, dossiersFromFrais } = await import("@/features/invoices/lib/bdg-split");
    const a = bdgSplitAmounts(2367588.3, 55);
    expect(a).toMatchObject({ fraisHT: 44000, fraisTTC: 52360, total: 2419948.3 });
    expect(bdgSplitProblem(a)).toBeNull();
    expect(dossiersFromFrais(52360)).toBe(55);
    expect(dossiersFromFrais(2271667.4)).toBeNull();
  });
  it("refuse des frais supérieurs aux débours", async () => {
    const { bdgSplitAmounts, bdgSplitProblem } = await import("@/features/invoices/lib/bdg-split");
    expect(bdgSplitProblem(bdgSplitAmounts(1000, 55))).toMatch(/ne peuvent pas dépasser/);
  });
});

describe("refacturation (liste de dossiers)", () => {
  it("le modèle est proposé pour chaque compagnie et se calcule en HT, TVA 19 %, TTC", async () => {
    const { computeBilling } = await import("@/features/billing/services/billing-calc");
    const { presetFits, presetById } = await import("@/features/billing/config");
    const preset = presetById("x_refact");
    expect(preset.m).toBe("refact");
    for (const client of ["CAAT", "CAAR", "GAM", "TRUST", "MLA"]) expect(presetFits(preset, client)).toBe(true);
    const rows: BillingRow[] = [
      { police: "383/vf/50/0/0", immat: "001579-823-06", lieu: "Relizane", dest: "Bejaia", km: "430", dt: "2026-12-05", pres: "ASSISTANCE LOURD", ht: "85000", dos: "A182412", obs: "SANS ASSISTANCE" },
      { ht: "15000" },
    ];
    const draft = { preset: "x_refact", bdgType: "pair" as const, rows };
    const { totals } = computeBilling(draft);
    expect(totals.ht).toBe(100000);
    expect(totals.tva).toBe(19000);
    expect(totals.ttc).toBe(119000);
  });

  it("la date ISO s'imprime jj/mm/aaaa, le texte libre reste tel quel", async () => {
    const { refactDate } = await import("@/features/billing/components/invoice-document");
    expect(refactDate("2026-12-05")).toBe("05/12/2026");
    expect(refactDate("5 déc.")).toBe("5 déc.");
  });
});

describe("facture TPA (tiers payant)", () => {
  it("reprend le calcul de la facture modèle : sinistre + 1 000 DA de frais + commission 1,5 %", async () => {
    const { computeBilling, trackingLabel } = await import("@/features/billing/services/billing-calc");
    const { presetFits, presetById } = await import("@/features/billing/config");
    const preset = presetById("x_tpa");
    expect(preset.m).toBe("tpa");
    for (const client of ["CAAT", "CAAR", "GAM", "TRUST", "MLA"]) expect(presetFits(preset, client)).toBe(true);
    const rows: BillingRow[] = [{ sin: "179483.89", frais: "1000", taux: "1,5" }];
    const { rows: computed, totals } = computeBilling({ preset: "x_tpa", bdgType: "pair", rows });
    expect(computed[0]?.com).toBe(2692.26);
    expect(totals.ht).toBe(183176.15);
    expect(totals.tva).toBe(34803.47);
    expect(totals.ttc).toBe(217979.62);
    const draft = { preset: "x_tpa", details: { sinistre: "2605012471" }, perTxt: "", succ: "", objet: "Tiers payant (TPA)", rows } as unknown as Parameters<typeof trackingLabel>[1];
    expect(trackingLabel(preset, draft)).toBe("Facture TPA sinistre 2605012471");
  });

  it("frais et taux restent modifiables", async () => {
    const { computeBilling } = await import("@/features/billing/services/billing-calc");
    const { totals } = computeBilling({ preset: "x_tpa", bdgType: "pair", rows: [{ sin: "100000", frais: "1500", taux: "2" }] });
    expect(totals.ht).toBe(103500);
    expect(totals.ttc).toBe(123165);
  });
});
