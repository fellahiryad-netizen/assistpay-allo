import { describe, expect, it } from "vitest";
import { missionPeople, namesMissionPerson } from "@/features/statement/lib/mission-people";

const people = missionPeople(["SOHAIB  REZZAG LEBZA", "SOHAIB REZZAG LEBZA", "ZINEEDDINE BOUSSA", "ALI"]);

describe("virements RH de frais de mission", () => {
  it("regroupe les doublons et ignore les noms d'un seul mot", () => {
    expect(people).toHaveLength(2);
  });
  it("reconnaît le libellé bancaire d'une personne en frais de mission", () => {
    expect(namesMissionPerson("Execution virement electronique en Faveur: SOHAIB REZZAG LEBZA", people)).toBe(true);
    expect(namesMissionPerson("Execution virement electronique en Faveur: ZINEEDDINE BOUSSA", people)).toBe(true);
    expect(namesMissionPerson("Execution virement electronique en Faveur: DEFICAR SARL", people)).toBe(false);
  });
});
