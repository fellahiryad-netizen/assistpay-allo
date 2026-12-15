import { describe, expect, it } from "vitest";
import { ribKey, ribValid } from "@/features/transfers/services/rib";
import { analyseTransfer } from "@/features/transfers/services/transfer-check";
import type { TransferLine } from "@/features/transfers/services/transfer-lines";

const knowledge = { accounts: new Map(), batches: [], byName: new Map<string, Set<string>>() };
const donor: TransferLine = { row: 1, banque: "032", agence: "00001", compte: "2737851208", cle: "90", nom: "EURL ALLO", prenom: "ASSISTANCE", adresse: "ALGER", montant: 872_400, sens: "D" };
function cherrak(agence: string, cle: string): TransferLine {
  return { row: 8, banque: "007", agence, compte: "0019500259", cle, nom: "CHERRAK", prenom: "ABDELHAKIM", adresse: "M'SILA", montant: 872_400, sens: "C" };
}
const options = { type: "B" as const, mois: "Octobre", fileName: "VRMNT_BDG_TEST.xlsx", selfId: null };

describe("compte CCP : agence 99999", () => {
  it("l'agence 00999 est bloquante, même avec une clé juste pour cette agence", () => {
    expect(ribKey("00999", "0019500259")).toBe(25);
    const analysis = analyseTransfer([donor, cherrak("00999", "25")], knowledge, options);
    const line = analysis.lines.find((item) => item.row === 8);
    expect(line?.severity).toBe("err");
    expect(line?.issues.some((issue) => issue.message.startsWith("Compte CCP : l'agence doit être 99999"))).toBe(true);
  });
  it("avec l'agence 99999 et la clé recalculée (32), la ligne n'est plus bloquée", () => {
    expect(ribKey("99999", "0019500259")).toBe(32);
    expect(ribValid("0079999900195002593 2".replace(/\s/g, ""))).toBe(true);
    const analysis = analyseTransfer([donor, cherrak("99999", "32")], knowledge, options);
    const line = analysis.lines.find((item) => item.row === 8);
    expect(line?.issues.some((issue) => issue.severity === "err")).toBe(false);
  });
});
