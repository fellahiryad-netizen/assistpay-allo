import { describe, expect, it } from "vitest";
import { messageSansAgencesInconnues } from "@/features/caar/services/caar-engine";

describe("message à la succursale : agence absente du réseau", () => {
  it("retire la ligne des codes absents et garde les autres points", () => {
    const message = "Bonjour,\n\nAprès contrôle du fichier « caar_constantine », merci de corriger les points suivants :\n\n- N° de police manquant ou en NA : 2 lignes (lignes 4, 9)\n- Codes agence absents du réseau CAAR : 75705 (3 lignes).\n\nCordialement.";
    const result = messageSansAgencesInconnues(message);
    expect(result).not.toContain("Codes agence absents");
    expect(result).toContain("N° de police manquant");
  });
  it("renvoie « aucune anomalie bloquante » s'il ne reste rien à corriger", () => {
    const message = "Bonjour,\n\nAprès contrôle du fichier « caar_constantine », merci de corriger les points suivants :\n\n- Codes agence absents du réseau CAAR : 75705 (3 lignes).\n\nCordialement.";
    const result = messageSansAgencesInconnues(message);
    expect(result).toContain("aucune anomalie bloquante");
    expect(result).toContain("caar_constantine");
  });
  it("ne touche pas un message sans cette ligne", () => {
    expect(messageSansAgencesInconnues("Bonjour,\n\n- Autre point\n")).toBe("Bonjour,\n\n- Autre point\n");
  });
});
