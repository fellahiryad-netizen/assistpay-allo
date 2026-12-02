import { describe, expect, it } from "vitest";
import { groupByProvider, sortRequests, stageIndex, stageTotals } from "@/features/provider-invoices/lib/fp-view";
import type { FpRequest } from "@/features/provider-invoices/services/fp-engine";

function req(id: string, num: string, date: string, st: FpRequest["st"], mt: number | null, nom = "AAA", prenom = "X"): FpRequest {
  return { id, p: "A", nom, prenom, num, date, mt, obs: "", st } as FpRequest;
}

const list = [req("1", "FACT00010/2026", "2026-10-01", "PAYEE", 100), req("2", "FACT00723/2026", "2026-11-20", "A_ETABLIR", null), req("3", "FACT00700/2026", "2026-11-20", "ENVOYEE", 250.5, "BBB")];

describe("vue du suivi des factures prestataires", () => {
  it("trie du plus récent au plus ancien, puis par numéro", () => {
    expect(sortRequests(list, "recent").map((r) => r.id)).toEqual(["2", "3", "1"]);
    expect(sortRequests(list, "ancien").map((r) => r.id)).toEqual(["1", "3", "2"]);
    expect(sortRequests(list, "montant")[0]?.id).toBe("3");
  });
  it("calcule nombre et montant par étape", () => {
    const totals = stageTotals(list);
    expect(totals.find((t) => t.statut === "ENVOYEE")).toEqual({ statut: "ENVOYEE", count: 1, amount: 250.5 });
    expect(totals.find((t) => t.statut === "A_ETABLIR")?.count).toBe(1);
  });
  it("donne la position dans le circuit", () => {
    expect(stageIndex("A_ETABLIR")).toBe(0);
    expect(stageIndex("PAYEE")).toBe(3);
    expect(stageIndex("ANNULEE")).toBe(-1);
  });
  it("groupe par prestataire en mettant les dossiers ouverts en premier", () => {
    const groups = groupByProvider(list, "2026-12-02");
    expect(groups.map((g) => g.name)).toEqual(["BBB X", "AAA X"]);
    expect(groups[0]?.late).toBe(1);
  });
});
