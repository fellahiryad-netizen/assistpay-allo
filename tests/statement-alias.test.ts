import { describe, expect, it } from "vitest";
import { aliasKnownKeys, baseLineKey, distinctKeys, sameStatementLabel, statementLineKey } from "@/features/statement/services/statement-parser";
import type { ParsedLine } from "@/features/statement/types";

function parsed(date: string, montant: number, libelle: string, sens: "CREDIT" | "DEBIT" = "DEBIT"): ParsedLine {
  return { key: statementLineKey({ date, sens, montant, libelle }), date, libelle, montant, sens, type: "VIRMT", numero: "" };
}

describe("lignes de relevé déjà connues sous un libellé plus court", () => {
  const short = "Execution virement électronique en Faveur: EMS CHAMPION";
  const long = "Execution virement électronique en Faveur: EMS CHAMPION POST EXPRESS REF 123";

  it("le libellé rallongé garde la clé de la ligne déjà classée", () => {
    const old = parsed("2026-03-16", 8092, short);
    const fresh = parsed("2026-03-16", 8092, long);
    expect(fresh.key).not.toBe(old.key);
    const [result] = aliasKnownKeys([fresh], [{ legacyId: old.key, date: old.date, sens: old.sens, montant: old.montant, libelle: short }]);
    expect(result?.key).toBe(old.key);
  });

  it("une ligne déjà reconnue par sa clé n'est pas touchée", () => {
    const line = parsed("2026-03-16", 8092, long);
    const [result] = aliasKnownKeys([line], [{ legacyId: line.key, date: line.date, sens: line.sens, montant: line.montant, libelle: long }]);
    expect(result?.key).toBe(line.key);
  });

  it("une ligne vraiment nouvelle reste nouvelle (autre montant ou autre jour)", () => {
    const old = parsed("2026-03-16", 8092, short);
    const known = [{ legacyId: old.key, date: old.date, sens: old.sens, montant: old.montant, libelle: short }];
    const other = parsed("2026-03-16", 8093, long);
    expect(aliasKnownKeys([other], known)[0]?.key).toBe(other.key);
    const later = parsed("2026-03-17", 8092, long);
    expect(aliasKnownKeys([later], known)[0]?.key).toBe(later.key);
  });

  it("deux virements identiques le même jour : une seule ligne est reprise, l'autre est nouvelle", () => {
    const old = parsed("2026-03-16", 8092, short);
    const a = parsed("2026-03-16", 8092, `${long} A`);
    const b = parsed("2026-03-16", 8092, `${long} B`);
    const result = aliasKnownKeys([a, b], [{ legacyId: old.key, date: old.date, sens: old.sens, montant: old.montant, libelle: short }]);
    expect(result.filter((line) => line.key === old.key)).toHaveLength(1);
    expect(result.filter((line) => line.key !== old.key)).toHaveLength(1);
  });

  it("un titre corrigé dans AssistPay est reconnu s'il n'y a qu'une ligne ce jour-là pour ce montant", () => {
    const fresh = parsed("2026-03-12", 11629735.05, "Virement Ordonné : Paiement prestataires Bris de Glace (BDG)");
    const known = [{ legacyId: "l20260312_1162973505_eja31e", date: "2026-03-12", sens: "DEBIT" as const, montant: 11629735.05, libelle: "VRMNT" }];
    expect(aliasKnownKeys([fresh], known)[0]?.key).toBe("l20260312_1162973505_eja31e");
  });

  it("compare les libellés sans tenir compte des espaces ni de la casse", () => {
    expect(sameStatementLabel("Virt  Telecompens/donneur d'ordre: GENERALE", "VIRT TELECOMPENS/DONNEUR D'ORDRE: GENERALE ASSURANCE MEDITER")).toBe(true);
    expect(sameStatementLabel("CNAS", "AUTORITE")).toBe(false);
  });
});

describe("virements identiques le même jour", () => {
  it("garde chaque ligne : la 2e et la 3e reçoivent un suffixe, la 1re garde la clé habituelle", () => {
    const base = { date: "2026-12-17", sens: "CREDIT" as const, montant: 900000, libelle: "Virt Telecompens/donneur d'ordre: COMPAGNIE ALGERIENNE D ASSURANCE ET", type: "VIRMT" as const, numero: "" };
    const key = statementLineKey(base);
    const out = distinctKeys([1, 2, 3].map(() => ({ ...base, key })));
    expect(out.map((line) => line.key)).toEqual([key, `${key}#2`, `${key}#3`]);
    expect(out.map((line) => baseLineKey(line.key))).toEqual([key, key, key]);
  });
});
