import { describe, expect, it } from "vitest";
import { previousYears, yearsLabel } from "@/features/partners/lib/previous-years";
import { refYear, requestLegacyId, requestRef } from "@/features/payment-requests/lib/request-ref";

describe("années précédentes des partenaires", () => {
  it("2024 et 2025 en 2026, puis 2026 s'ajoute en 2027", () => {
    expect(previousYears("2026-12-19")).toEqual([2024, 2025]);
    expect(previousYears("2027-01-02")).toEqual([2024, 2025, 2026]);
    expect(yearsLabel([2024, 2025])).toBe("2024 et 2025");
    expect(yearsLabel([2024, 2025, 2026])).toBe("2024, 2025 et 2026");
  });
});

describe("demandes de paiement : le numéro repart à 0001 chaque année", () => {
  it("référence et identifiant interne", () => {
    expect(requestRef(1, 2027)).toBe("0001/2027AS");
    expect(requestLegacyId(815, 2026)).toBe("dp-0815");
    expect(requestLegacyId(1, 2027)).toBe("dp-2027-0001");
    expect(refYear("0815/2026AS")).toBe(2026);
    expect(refYear("")).toBeNull();
  });
});
