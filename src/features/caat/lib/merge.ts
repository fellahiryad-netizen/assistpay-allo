import { CAAT_SUCCS, RESEAU_CAAT, caatKey, type CaatAgence, type CaatSucc } from "@/features/caat/data/reseau";

/** Agence du réseau CAAT telle qu'affichée : données, origine et dernière modification. */
export interface CaatAgenceRow extends CaatAgence {
  origine: "fichier" | "ajout" | "modifiee";
  archive: boolean;
  majPar: string;
  majLe: string;
}

/** Modification saisie à la main (ajout, correction ou archivage d'une agence). */
export interface CaatEdit {
  code: string;
  succ: CaatSucc;
  type: "AG" | "AGA";
  nom: string;
  email: string;
  archive: boolean;
  origine: "ajout" | "modifiee";
  majPar: string;
  majLe: string;
}

export function readEdits(value: unknown): CaatEdit[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): CaatEdit[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const succ = CAAT_SUCCS.find((key) => key === item.succ);
    if (typeof item.code !== "string" || !succ) return [];
    const text = (field: string): string => (typeof item[field] === "string" ? (item[field] as string) : "");
    return [{ code: item.code, succ, type: item.type === "AGA" ? "AGA" : "AG", nom: text("nom"), email: text("email"), archive: item.archive === true, origine: item.origine === "ajout" ? "ajout" : "modifiee", majPar: text("majPar"), majLe: text("majLe") }];
  });
}

/** Réseau CAAT : fichier d'origine fusionné avec les modifications saisies (les modifications priment). Fonction pure, utilisée aussi par les tests. */
export function mergeReseau(edits: readonly CaatEdit[]): CaatAgenceRow[] {
  const rows = new Map<string, CaatAgenceRow>();
  for (const agence of RESEAU_CAAT) rows.set(caatKey(agence.succ, agence.code), { ...agence, origine: "fichier", archive: false, majPar: "", majLe: "" });
  for (const edit of edits) rows.set(caatKey(edit.succ, edit.code), { code: edit.code, succ: edit.succ, type: edit.type, nom: edit.nom, email: edit.email, origine: edit.origine, archive: edit.archive, majPar: edit.majPar, majLe: edit.majLe });
  return [...rows.values()].sort((a, b) => CAAT_SUCCS.indexOf(a.succ) - CAAT_SUCCS.indexOf(b.succ) || a.code.localeCompare(b.code, "fr", { numeric: true }));
}

