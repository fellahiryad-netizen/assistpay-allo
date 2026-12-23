import { describe, expect, it } from "vitest";
import { decideBatchSchema } from "@/features/transfers/schemas";

describe("rejet d'un envoi", () => {
  it("accepte une décision avec motif", () => {
    expect(decideBatchSchema.safeParse({ id: "b1", statut: "rejete", comment: "Doublon" }).success).toBe(true);
  });
});
