import { afterEach, describe, expect, it } from "vitest";
import { cookiePath, normalizeBasePath, withBasePath } from "@/lib/base-path";

const ORIGINAL = process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH;
  else process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH = ORIGINAL;
});

describe("préfixe de publication", () => {
  it("normalise le préfixe", () => {
    expect(normalizeBasePath(undefined)).toBe("");
    expect(normalizeBasePath("")).toBe("");
    expect(normalizeBasePath("/")).toBe("");
    expect(normalizeBasePath("assistpay-allo")).toBe("/assistpay-allo");
    expect(normalizeBasePath("/assistpay-allo/")).toBe("/assistpay-allo");
  });

  it("laisse les chemins inchangés sans préfixe", () => {
    delete process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH;
    expect(withBasePath("/api/health")).toBe("/api/health");
    expect(cookiePath()).toBe("/");
  });

  it("préfixe les chemins internes", () => {
    process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH = "/assistpay-allo";
    expect(withBasePath("/api/sauvegarde?format=json")).toBe("/assistpay-allo/api/sauvegarde?format=json");
    expect(withBasePath("/assistpay-allo/api/health")).toBe("/assistpay-allo/api/health");
    expect(withBasePath("mailto:a@b.c")).toBe("mailto:a@b.c");
    expect(cookiePath()).toBe("/assistpay-allo");
  });
});
