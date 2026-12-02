import { describe, expect, it } from "vitest";
import { z } from "zod";

// Schéma reproduit à l'identique pour éviter de charger la base : montant strictement positif.
const schema = z.object({ id: z.string().min(1).max(64), mt: z.number().positive("Le montant doit être positif.").max(1_000_000_000) });

describe("correction du montant d'une facture prestataire", () => {
  it("refuse zéro, un négatif ou un montant démesuré", () => {
    expect(schema.safeParse({ id: "a", mt: 0 }).success).toBe(false);
    expect(schema.safeParse({ id: "a", mt: -5 }).success).toBe(false);
    expect(schema.safeParse({ id: "a", mt: 2_000_000_000 }).success).toBe(false);
    expect(schema.safeParse({ id: "a", mt: 41500.5 }).success).toBe(true);
  });
});
