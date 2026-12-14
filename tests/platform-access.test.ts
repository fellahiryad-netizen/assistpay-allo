import { describe, expect, it } from "vitest";
import { canSeePlatformAccess } from "@/features/platform-access/access";
import { platformAccountSchema } from "@/features/platform-access/schemas";

describe("accès plateforme", () => {
  it("n'est visible que pour Riad FELLAHI et le gérant, administrateurs", () => {
    expect(canSeePlatformAccess({ email: "rfellahi@alloassistance.dz", isAdmin: true })).toBe(true);
    expect(canSeePlatformAccess({ email: "AHAMADAS@alloassistance.dz", isAdmin: true })).toBe(true);
    expect(canSeePlatformAccess({ email: "abderraouf@alloassistance.dz", isAdmin: true })).toBe(false);
    expect(canSeePlatformAccess({ email: "karabdiou@alloassistance.dz", isAdmin: false })).toBe(false);
    expect(canSeePlatformAccess({ email: "rfellahi@alloassistance.dz", isAdmin: false })).toBe(false);
  });

  it("exige succursale et nom d'agence", () => {
    const base = { plateforme: "CAAT", succursale: "ALGER I", categorie: "AGENCE", code: "101", nom: "Amirouch", identifiant: "", motDePasse: "", note: "" };
    expect(platformAccountSchema.safeParse(base).success).toBe(true);
    expect(platformAccountSchema.safeParse({ ...base, nom: " " }).success).toBe(false);
    expect(platformAccountSchema.safeParse({ ...base, succursale: "" }).success).toBe(false);
    expect(platformAccountSchema.safeParse({ ...base, plateforme: "MLA" }).success).toBe(false);
  });
});
