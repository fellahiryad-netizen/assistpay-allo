import { describe, expect, it } from "vitest";
import { CAAT_SUCCS, RESEAU_CAAT, caatKey } from "@/features/caat/data/reseau";
import { mergeReseau } from "@/features/caat/lib/merge";

describe("réseau CAAT", () => {
  it("reprend les agences du fichier, sans doublon succursale + code, et sans mot de passe", () => {
    expect(RESEAU_CAAT.length).toBe(218);
    expect(new Set(RESEAU_CAAT.map((a) => caatKey(a.succ, a.code))).size).toBe(RESEAU_CAAT.length);
    expect(new Set(RESEAU_CAAT.map((a) => a.succ))).toEqual(new Set(CAAT_SUCCS));
    expect(JSON.stringify(RESEAU_CAAT)).not.toMatch(/password|mot de passe/i);
  });
  it("applique les modifications, ajouts et archivages saisis", () => {
    const base = RESEAU_CAAT.find((a) => a.succ === "Alger I" && a.code === "101");
    expect(base?.nom).toBe("Amirouch");
    const edit = (over: object) => ({ code: "101", succ: "Alger I" as const, type: "AG" as const, nom: "Amirouche", email: "", archive: false, origine: "modifiee" as const, majPar: "T", majLe: "2026-12-06", ...over });
    const merged = mergeReseau([edit({}), edit({ code: "999", nom: "Nouvelle", origine: "ajout" as const }), edit({ code: "102", nom: "Hassiba Ben Bouali", archive: true })]);
    expect(merged.find((a) => a.code === "101")?.nom).toBe("Amirouche");
    expect(merged.find((a) => a.code === "999")?.origine).toBe("ajout");
    expect(merged.find((a) => a.code === "102")?.archive).toBe(true);
    expect(merged.length).toBe(RESEAU_CAAT.length + 1);
  });
});

import { mergeCaarReseau, reseauForControl } from "@/features/caar/lib/reseau-merge";
import { makeFinder } from "@/features/caar/data/reseau";

describe("réseau CAAR modifiable", () => {
  const edit = (over: object) => ({ code: "301", succ: "ANNABA" as const, type: "AGD" as const, directeur: "X", adresse: "", wilaya: "", archive: false, origine: "modifiee" as const, majPar: "T", majLe: "2026-12-06", ...over });
  it("une agence retirée n'est plus reconnue par le contrôle, une agence modifiée l'est avec sa nouvelle succursale", () => {
    expect(makeFinder([])("301")?.succ).toBe("ANNABA");
    expect(makeFinder(reseauForControl([], [edit({ archive: true })]))("301")).toBeUndefined();
    expect(makeFinder(reseauForControl([], [edit({ succ: "ORAN" })]))("301")?.succ).toBe("ORAN");
  });
  it("la liste affichée garde les agences retirées et marque les ajouts", () => {
    const rows = mergeCaarReseau([], [edit({ archive: true }), edit({ code: "9999", origine: "ajout" as const })]);
    expect(rows.find((r) => r.code === "301")?.archive).toBe(true);
    expect(rows.find((r) => r.code === "9999")?.origine).toBe("ajout");
  });
});
