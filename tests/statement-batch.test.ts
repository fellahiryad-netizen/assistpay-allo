import { describe, expect, it } from "vitest";
import { processEach } from "@/features/statement/lib/batch";

/** Validation d'un lot du relevé : chaque ligne est traitée seule (« 27 à valider, 3 validées »). */
describe("traitement d'un lot ligne par ligne", () => {
  const keys = Array.from({ length: 27 }, (_, index) => `L${index + 1}`);

  it("un conflit sur une ligne n'arrête pas les autres", async () => {
    const outcome = await processEach(keys, (key) => key, async (key) => (key === "L4" ? "Facture déjà réglée." : null));
    expect(outcome.done).toHaveLength(26);
    expect(outcome.done).not.toContain("L4");
    expect(outcome.failures).toEqual([{ key: "L4", reason: "Facture déjà réglée." }]);
  });

  it("une exception sur une ligne devient un échec de cette ligne seule", async () => {
    const outcome = await processEach(keys, (key) => key, async (key) => {
      if (key === "L10") throw new Error("La facture vient d'être modifiée.");
      return null;
    });
    expect(outcome.done).toHaveLength(26);
    expect(outcome.failures).toEqual([{ key: "L10", reason: "La facture vient d'être modifiée." }]);
  });

  it("relancer le lot ne règle pas deux fois : les lignes déjà validées comptent comme faites", async () => {
    const settled = new Set<string>();
    const work = async (key: string): Promise<string | null> => {
      if (key === "L4" && !settled.has("L4-fixed")) return "Facture déjà réglée.";
      settled.add(key);
      return null;
    };
    const first = await processEach(keys, (key) => key, work);
    expect(first.failures).toHaveLength(1);
    const writes: string[] = [];
    const second = await processEach(first.failures.map((f) => f.key), (key) => key, async (key) => {
      writes.push(key);
      return null;
    });
    expect(second.done).toEqual(["L4"]);
    expect(writes).toEqual(["L4"]);
  });

  it("lot vide : rien de fait, rien d'échoué", async () => {
    const outcome = await processEach([], (key: string) => key, async () => null);
    expect(outcome).toEqual({ done: [], failures: [] });
  });
});
