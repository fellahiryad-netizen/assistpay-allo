import { describe, expect, it } from "vitest";
import { addLinesIn, createEnvoiIn, updateEnvoiIn } from "@/features/courrier/lib/envois";
import type { EnvoiLine } from "@/features/courrier/types";

const line = (id: string, nom: string, qnt = 1): EnvoiLine => ({ brancheId: id, compagnie: "CAAT", designation: nom, qnt, destination: "ORAN", observation: "COURRIER : DOCUMENT FACTURATION" });

function base() {
  const made = createEnvoiIn({ seq: 0, items: [] }, { annee: 2026, creeLe: "2026-12-22T09:00:00.000Z", creePar: "Test", creeParId: "u", date: "2026-12-22", ramasseur: "", remarque: "", lignes: [line("a", "SUCCURSALE CAAT ORAN", 2)] });
  if (!made.ok) throw new Error("création");
  return made;
}

describe("Ajout d'une succursale à un bordereau déjà établi", () => {
  it("garde le numéro, ajoute la ligne et recalcule le total", () => {
    const made = base();
    const result = addLinesIn(made.doc, made.value.numero, [line("b", "SUCCURSALE CAAT SETIF", 3)]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.after.numero).toBe(made.value.numero);
    expect(result.value.after.lignes.map((l) => l.designation)).toEqual(["SUCCURSALE CAAT ORAN", "SUCCURSALE CAAT SETIF"]);
    expect(result.value.after.total).toBe(5);
    expect(result.doc.items).toHaveLength(1);
  });

  it("refuse une succursale déjà présente, un bordereau ramassé ou annulé", () => {
    const made = base();
    expect(addLinesIn(made.doc, made.value.numero, [line("a", "SUCCURSALE CAAT ORAN")])).toMatchObject({ ok: false });
    const picked = updateEnvoiIn(made.doc, made.value.numero, { ramasseLe: "2026-12-22", ramasseur: "", remarque: "" }, "2026-12-22");
    if (!picked.ok) throw new Error("ramassage");
    expect(addLinesIn(picked.doc, made.value.numero, [line("b", "X")])).toMatchObject({ ok: false });
    expect(addLinesIn(made.doc, "BE-2026-999", [line("b", "X")])).toMatchObject({ ok: false });
  });
});
