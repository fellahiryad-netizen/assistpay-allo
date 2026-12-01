import { describe, expect, it } from "vitest";
import { snapshotOf } from "@/features/journal/lib/snapshot";

describe("snapshotOf", () => {
  it("garde les valeurs simples et met dates et objets en texte", () => {
    const snap = snapshotOf({ id: "a", n: 3, ok: true, vide: null, absent: undefined, date: new Date("2026-09-27T00:00:00Z"), extra: { x: 1 }, liste: ["a", "b"] });
    expect(snap).toEqual({ id: "a", n: 3, ok: true, vide: null, absent: null, date: "2026-09-27T00:00:00.000Z", extra: '{"x":1}', liste: '["a","b"]' });
  });
});
