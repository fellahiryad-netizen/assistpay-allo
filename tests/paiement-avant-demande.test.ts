import { describe, expect, it } from "vitest";
import { paymentBeforeRequest } from "@/features/payment-requests/lib/payment-date-rule";

const dp = [{ ref: "1231/2026AS", date: "2026-10-27" }];

describe("règlement avant la demande de paiement", () => {
  it("refuse une date antérieure à la demande", () => {
    expect(paymentBeforeRequest("2026-09-27", dp)).toContain("antérieure à la demande de paiement 1231/2026AS");
  });
  it("accepte le jour même et après", () => {
    expect(paymentBeforeRequest("2026-10-27", dp)).toBeNull();
    expect(paymentBeforeRequest("2026-11-02", dp)).toBeNull();
  });
  it("ne bloque pas sans demande, sans date ou sans date de demande", () => {
    expect(paymentBeforeRequest("2026-09-27", [])).toBeNull();
    expect(paymentBeforeRequest(null, dp)).toBeNull();
    expect(paymentBeforeRequest("2026-09-27", [{ ref: "x", date: null }])).toBeNull();
  });
  it("se base sur la demande la plus récente quand il y en a plusieurs", () => {
    const message = paymentBeforeRequest("2026-10-01", [{ ref: "A", date: "2026-09-01" }, { ref: "B", date: "2026-10-15" }]);
    expect(message).toContain("B");
  });
});
