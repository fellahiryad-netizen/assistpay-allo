import { describe, expect, it } from "vitest";
import { TRANSFER_PRODUCTS } from "@/features/transfers/services/rib";
import { sheetSchema } from "@/features/transfers/schemas";

describe("état de virement : produit « Autre »", () => {
  it("propose Assistance, BDG et Autre", () => {
    expect(Object.keys(TRANSFER_PRODUCTS)).toEqual(["A", "B", "C"]);
    expect(TRANSFER_PRODUCTS.C).toMatchObject({ label: "Autre", file: "VRMNT_AUTRE", dpProduct: "Autre" });
  });
  it("accepte le produit C à la génération", () => {
    expect(sheetSchema.safeParse({ product: "C", requestIds: ["x"], grouped: false }).success).toBe(true);
  });
});
