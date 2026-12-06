import { RESEAU_CAAR, RESEAU_LABELS, reseauKey, type ReseauAjout, type ReseauSucc } from "@/features/caar/data/reseau";

/** Modification saisie à la main dans le réseau CAAR (correction, ajout ou retrait d'une agence). */
export interface CaarEdit {
  code: string;
  succ: ReseauSucc;
  type: "AGD" | "AGA";
  directeur: string;
  adresse: string;
  wilaya: string;
  archive: boolean;
  origine: "ajout" | "modifiee";
  majPar: string;
  majLe: string;
}

/** Agence du réseau CAAR telle qu'affichée dans l'onglet « Réseau CAAR ». */
export interface CaarReseauRow {
  code: string;
  succ: ReseauSucc;
  type: "AGD" | "AGA";
  directeur: string;
  adresse: string;
  wilaya: string;
  origine: "fichier" | "ajout" | "modifiee";
  archive: boolean;
  majPar: string;
  majLe: string;
  /** Fichier de production dans lequel un code ajouté a été rencontré. */
  fichier: string;
}

const SUCC_ORDER = Object.keys(RESEAU_LABELS) as ReseauSucc[];

/** Réseau CAAR affiché : fichier d'origine, agences ajoutées depuis le contrôle des fichiers, puis modifications saisies (elles priment). */
export function mergeCaarReseau(ajouts: readonly ReseauAjout[], edits: readonly CaarEdit[]): CaarReseauRow[] {
  const rows = new Map<string, CaarReseauRow>();
  for (const a of RESEAU_CAAR) rows.set(reseauKey(a.code), { ...a, origine: "fichier", archive: false, majPar: "", majLe: "", fichier: "" });
  for (const a of ajouts) rows.set(reseauKey(a.code), { code: a.code, succ: a.succ, type: a.type, directeur: a.directeur, adresse: a.adresse, wilaya: a.wilaya, origine: "ajout", archive: false, majPar: a.ajoutePar, majLe: a.ajouteLe, fichier: a.fichier });
  for (const e of edits) rows.set(reseauKey(e.code), { code: e.code, succ: e.succ, type: e.type, directeur: e.directeur, adresse: e.adresse, wilaya: e.wilaya, origine: e.origine, archive: e.archive, majPar: e.majPar, majLe: e.majLe, fichier: rows.get(reseauKey(e.code))?.fichier ?? "" });
  return [...rows.values()].sort((a, b) => SUCC_ORDER.indexOf(a.succ) - SUCC_ORDER.indexOf(b.succ) || a.code.localeCompare(b.code, "fr", { numeric: true }));
}

/** Entrées passées au contrôle des fichiers : agences ajoutées ou corrigées (reconnues), agences retirées (plus reconnues). */
export function reseauForControl(ajouts: readonly ReseauAjout[], edits: readonly CaarEdit[]): ReseauAjout[] {
  return mergeCaarReseau(ajouts, edits)
    .filter((row) => row.origine !== "fichier" || row.archive)
    .map((row) => ({ code: row.code, succ: row.succ, type: row.type, directeur: row.directeur, adresse: row.adresse, wilaya: row.wilaya, ajoutePar: row.majPar, ajouteLe: row.majLe, fichier: row.fichier, ...(row.archive ? { retire: true } : {}) }));
}
