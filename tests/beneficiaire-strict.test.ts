import { describe, expect, it } from "vitest";
import { sameBeneficiaryStrict } from "@/utils/text";

describe("Même bénéficiaire (version stricte pour affecter un virement à une facture)", () => {
  it("ne confond pas deux personnes qui partagent un nom ou un prénom", () => {
    expect(sameBeneficiaryStrict("EURL NABIL", "MENELLA NABILA SOUAD")).toBe(false);
    expect(sameBeneficiaryStrict("SAKHRI AHMED", "SAKHRI LARNANE MOHAMED")).toBe(false);
    expect(sameBeneficiaryStrict("OUKACI KHALED", "OUKACI MOULOUD")).toBe(false);
    expect(sameBeneficiaryStrict("SAHRAOUI MESSAOUD", "SAHRAOUI OMAR")).toBe(false);
    expect(sameBeneficiaryStrict("EURL NABIL", "GUEMMACHE NABIL")).toBe(false);
  });

  it("reconnaît le même nom écrit autrement", () => {
    expect(sameBeneficiaryStrict("EURL NABIL", "NABIL")).toBe(true);
    expect(sameBeneficiaryStrict("BOUAFIA MOHAMED", "MOHAMED BOUAFIA")).toBe(true);
    expect(sameBeneficiaryStrict("BOUAFIA  MOHAMED", "BOUAFIA MOHAMED")).toBe(true);
    expect(sameBeneficiaryStrict("MESSAOUDI HOUSSEM EDDINE", "MESSAOUDI HOUSSEM EDDINE (ALGER)")).toBe(true);
    expect(sameBeneficiaryStrict("SARL SOS GLASS", "SOS GLASS")).toBe(true);
  });

  it("refuse un nom vide", () => {
    expect(sameBeneficiaryStrict("", "NABIL")).toBe(false);
  });
});

describe("Même bénéficiaire strict : prénoms voisins", () => {
  it("ne confond pas KARIM et KARIMA, ni NABIL et NABILA", () => {
    expect(sameBeneficiaryStrict("BENALI KARIM", "BENALI KARIMA")).toBe(false);
    expect(sameBeneficiaryStrict("NABIL", "NABILA")).toBe(false);
  });
  it("tolère une faute de frappe d'une lettre sur un nom long", () => {
    expect(sameBeneficiaryStrict("MESSAOUDI HOUSSEM EDDINE", "MESSAOUDI HOUSSEM EDINE")).toBe(true);
    expect(sameBeneficiaryStrict("MESSAOUDI HOUSSEM EDDINE", "MESSAOUDI HOUSSEM EDDINEE")).toBe(true);
  });
});
