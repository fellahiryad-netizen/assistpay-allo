import { describe, expect, it } from "vitest";
import { batchProductLabel } from "@/features/transfers/lib/batch-product";

const credit = (name: string, amount: number): unknown[] => [2, "021", "00027", "1130067228", "25", name, "", "ALGER", amount, "C", 0, 0];
const debit: unknown[] = [1, "032", "00001", "2737851208", "90", "EURL ALLO", "ASSISTANCE", "ALGER", 13740, "D", 0, 0];
const refunds = [{ beneficiaire: "KERD SAMIRA", montant: 8000 }, { beneficiaire: "BOUAOUN HOUSSEM EDDINE", montant: 5740 }];

describe("libellé du type d'un lot", () => {
  it("appelle « Remboursement » un lot « Autre » fait uniquement de remboursements", () => {
    expect(batchProductLabel("C", [debit, credit("KERD", 8000), credit("BOUAOUN HOUSSEM EDDINE", 5740)], refunds, "Autre")).toBe("Remboursement");
  });
  it("signale un lot mélangé", () => {
    expect(batchProductLabel("C", [debit, credit("KERD SAMIRA", 8000), credit("SARL INFO", 90000)], refunds, "Autre")).toBe("Autre (dont remboursements)");
  });
  it("ne touche pas aux lots assistance et BDG", () => {
    expect(batchProductLabel("B", [debit, credit("KERD SAMIRA", 8000)], refunds, "BDG")).toBe("BDG");
  });
});

import { onlyRefunds, REFUND_FILE } from "@/features/transfers/lib/batch-product";

describe("fichier de remboursements", () => {
  it("nomme le fichier VRMNT_REMBOURSEMENT quand toutes les demandes sont des remboursements", () => {
    expect(REFUND_FILE).toBe("VRMNT_REMBOURSEMENT");
    expect(onlyRefunds([{ nature: "Remboursement CAAT", extra: {} }, { nature: "BON DE REMBOURSEMENT", extra: {} }])).toBe(true);
  });
  it("garde VRMNT_AUTRE dès qu'une demande n'est pas un remboursement", () => {
    expect(onlyRefunds([{ nature: "Remboursement CAAT", extra: {} }, { nature: "Achat matériel", extra: {} }])).toBe(false);
    expect(onlyRefunds([])).toBe(false);
  });
});
