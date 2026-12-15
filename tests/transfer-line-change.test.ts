import { describe, expect, it } from "vitest";
import { applyLineChange, creditTotals } from "@/features/transfers/lib/line-change";
import type { TransferLine } from "@/features/transfers/services/transfer-lines";

const donor: TransferLine = { row: 2, banque: "007", agence: "99999", compte: "0000000001", cle: "00", nom: "ALLO", prenom: "", adresse: "", montant: 300, sens: "D" };
const credit = (row: number, compte: string, montant: number): TransferLine => ({ row, banque: "007", agence: "99999", compte, cle: "11", nom: `P${row}`, prenom: "X", adresse: "ALGER", montant, sens: "C" });
const lines = [donor, credit(3, "0000000002", 100), credit(4, "0000000003", 200)];
const base = { nom: "NEW", prenom: "PRESTA", adresse: "ORAN", rib: "00799999000000000422", montant: 50 };

describe("modification des lignes d'un envoi", () => {
  it("ajoute une ligne et recalcule la ligne débitrice", () => {
    const result = applyLineChange(lines, { op: "ajouter", row: 0, ...base });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nb).toBe(3);
    expect(result.credit).toBe(350);
    expect(result.lines.find((line) => line.sens === "D")?.montant).toBe(350);
    expect(result.lines.at(-1)?.row).toBe(5);
    expect(creditTotals(result.lines)).toEqual({ credit: 350, nb: 3 });
  });

  it("refuse un second virement au même compte", () => {
    const result = applyLineChange(lines, { op: "ajouter", row: 0, ...base, rib: "00799999000000000211" });
    expect(result.ok).toBe(false);
  });

  it("retire une ligne et recalcule le total", () => {
    const result = applyLineChange(lines, { op: "retirer", row: 3, nom: "P3", prenom: "X", adresse: "ALGER", rib: "00799999000000000211", montant: 100 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nb).toBe(1);
    expect(result.lines.find((line) => line.sens === "D")?.montant).toBe(200);
  });

  it("refuse le retrait si la ligne a changé depuis la demande", () => {
    const result = applyLineChange(lines, { op: "retirer", row: 3, nom: "P3", prenom: "X", adresse: "ALGER", rib: "00799999000000000211", montant: 999 });
    expect(result.ok).toBe(false);
  });

  it("ne laisse pas un envoi vide", () => {
    const one = [donor, credit(3, "0000000002", 100)];
    const result = applyLineChange(one, { op: "retirer", row: 3, nom: "P3", prenom: "X", adresse: "ALGER", rib: "00799999000000000211", montant: 100 });
    expect(result.ok).toBe(false);
  });
});
