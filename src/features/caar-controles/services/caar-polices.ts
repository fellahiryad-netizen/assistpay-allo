import { CAAR_LABELS, agenceCode, immatNorm, policeBase, ymKey, ymLabel, type CaarAnalysis, type CaarBaseRow, type CaarSucc } from "@/features/caar-regul/services/caar-regul-engine";

/* Conservation des polices des fichiers de régularisation CAAR et croisement avec la production facturée à l'avance (90 %).
   Fonctions pures, sans calcul de facture : lecture seule des écarts de polices. */

/** Nature d'une ligne conservée : valide, annulation (prime négative) ou changement de formule. */
export type CaarFlag = 0 | 1 | 2;

/** Ligne conservée : [code agence, police sans avenant, immatriculation, index de la formule, part ALLO 47 %, indicateur, index du fichier d'origine]. */
export type CaarFichierRow = [string, string, string, number, number, CaarFlag, number];

/** Polices d'un fichier de régularisation conservées pour un mois (réglage « caarregul:fichier:SUCC:AAAA-MM »). */
export interface CaarFichier {
  succ: string;
  ym: number;
  maj: string;
  fichiers: string[];
  formules: string[];
  rows: CaarFichierRow[];
}

/** Statut d'une police de l'avance absente de la régularisation. */
export type CaarStatut = "REPORTEE" | "REPORTEE_PROBABLE" | "ANNULEE" | "INTROUVABLE";

/** Libellés des statuts. */
export const CAAR_STATUT_LABELS: Readonly<Record<CaarStatut, string>> = { REPORTEE: "Reportée", REPORTEE_PROBABLE: "Reportée probable", ANNULEE: "Annulée", INTROUVABLE: "Introuvable" };

/** Mention portée par une police introuvable dont une ligne négative existe : le changement de formule est possible. */
export const CAAR_REMARQUE_FORMULE = "changement de formule possible";

/** Police issue du croisement. */
export interface CaarPoliceRow {
  succ: string;
  agence: string;
  ym: number;
  police: string;
  immat: string;
  formule: string;
  allo: number;
  source: "base" | "regul";
  statut: CaarStatut | "";
  reapparition: number[];
  reapparitionSource: "regul" | "base" | "";
  annulee: boolean;
  remarque: string;
  /** Vrai / faux selon la base activité, null si elle n'est pas chargée. */
  sinistre: boolean | null;
}

/** Résultat du croisement pour une succursale. */
export interface CaarPolicesSucc {
  succ: string;
  moisRegul: number[];
  moisSansRegul: number[];
  absentes: CaarPoliceRow[];
  annulees: CaarPoliceRow[];
  sinistrees: CaarPoliceRow[];
  annuleesSinistre: CaarPoliceRow[];
}

/** Compteurs d'une succursale par agence. */
export interface CaarAgenceCount {
  succ: string;
  agence: string;
  absentes: number;
  reportees: number;
  reporteesProbables: number;
  annulees: number;
  introuvables: number;
  annuleesTotal: number;
  sinistrees: number;
  annuleesSinistre: number;
}

/** Résultat par succursale, avec ventilation par agence. */
export interface CaarPolicesBlock {
  result: CaarPolicesSucc;
  agences: CaarAgenceCount[];
}

/** Données de l'écran « Polices non retrouvées ». */
export interface CaarPolicesView {
  blocks: CaarPolicesBlock[];
  sinLoaded: boolean;
  sansRegul: string[];
}

/** Filtres de l'écran et de l'export. */
export interface CaarPolicesQuery {
  succ: string;
  agence: string;
  statut: CaarStatut | "";
  ym: number | null;
}

/** Limite de lignes par envoi (le corps d'une server action est plafonné). */
export const CAAR_LOT_LIGNES = 15000;

/** Clé du réglage d'un fichier de régularisation conservé. */
export const caarFichierKey = (succ: string, ym: number): string => `caarregul:fichier:${succ}:${ymKey(ym)}`;

/** Préfixe des réglages des fichiers conservés d'une succursale. */
export const caarFichierPrefix = (succ: string): string => `caarregul:fichier:${succ}:`;

const cut = (value: string, max: number): string => (value.length > max ? value.slice(0, max) : value);
const keyOf = (police: string, immat: string): string => `${policeBase(police)}|${immatNorm(immat)}`;
const legible = (immat: string): boolean => immatNorm(immat).length >= 4;
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Fichiers à conserver (un par mois) construits depuis l'analyse en cours : lignes comptées, annulations et changements de formule. */
export function buildCaarFichiers(a: CaarAnalysis, maj: string): CaarFichier[] {
  const mark = (x: { ym: number; pb: string; im: string; prime: number; de: string }): string => `${x.ym}|${x.pb}|${x.im}|${x.prime}|${x.de}`;
  const annul = new Set(a.annul.map(mark));
  const garan = new Set(a.garan.map(mark));
  return a.months
    .map((ym) => {
      const fichiers: string[] = [];
      const formules: string[] = [];
      const rows: CaarFichierRow[] = [];
      for (const x of a.C.filter((l) => l.ym === ym)) {
        const name = cut(x.fichier, 200);
        let o = fichiers.indexOf(name);
        if (o < 0) o = fichiers.push(name) - 1;
        const formule = cut(x.formule, 80);
        let f = formules.indexOf(formule);
        if (f < 0) f = formules.push(formule) - 1;
        const flag: CaarFlag = annul.has(mark(x)) ? 1 : garan.has(mark(x)) ? 2 : 0;
        rows.push([cut(agenceCode(x.agence), 20), cut(x.pb, 80), cut(x.immat, 80), f, r2(x.allo), flag, o]);
      }
      return { succ: a.s, ym, maj, fichiers, formules, rows };
    })
    .filter((f) => f.rows.length > 0);
}

/** Découpe un fichier en lots d'au plus `max` lignes (mêmes clés, à fusionner côté serveur). */
export function decouperCaarFichier(f: CaarFichier, max: number = CAAR_LOT_LIGNES): CaarFichier[] {
  if (f.rows.length <= max) return [f];
  const lots: CaarFichier[] = [];
  for (let i = 0; i < f.rows.length; i += max) lots.push({ ...f, rows: f.rows.slice(i, i + max) });
  return lots;
}

/**
 * Fusionne un envoi avec l'enregistrement existant du même mois, par nom de fichier : les fichiers rechargés sont remplacés,
 * les autres conservés. Avec `suite`, l'envoi complète un lot précédent du même chargement (rien n'est remplacé).
 */
export function fusionnerCaarFichier(existing: CaarFichier | null, incoming: CaarFichier, suite: boolean): { fichier: CaarFichier; conserves: string[] } {
  const fichiers: string[] = [];
  const formules: string[] = [];
  const rows: CaarFichierRow[] = [];
  const fi = (name: string): number => (fichiers.includes(name) ? fichiers.indexOf(name) : fichiers.push(name) - 1);
  const fo = (name: string): number => (formules.includes(name) ? formules.indexOf(name) : formules.push(name) - 1);
  const replaced = new Set(suite ? [] : incoming.fichiers);
  const conserves: string[] = [];
  if (existing) {
    for (const r of existing.rows) {
      const name = existing.fichiers[r[6]] ?? "";
      if (replaced.has(name)) continue;
      rows.push([r[0], r[1], r[2], fo(existing.formules[r[3]] ?? ""), r[4], r[5], fi(name)]);
    }
    for (const name of existing.fichiers) if (!replaced.has(name) && !suite) conserves.push(name);
  }
  for (const r of incoming.rows) rows.push([r[0], r[1], r[2], fo(incoming.formules[r[3]] ?? ""), r[4], r[5], fi(incoming.fichiers[r[6]] ?? "fichier")]);
  return { fichier: { ...incoming, fichiers, formules, rows }, conserves };
}

/** Lit un réglage « caarregul:fichier:* » : renvoie null si la forme est inconnue, sans jamais lever d'erreur. */
export function lireCaarFichier(value: unknown): CaarFichier | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((e) => typeof e === "string");
  if (typeof v.succ !== "string" || typeof v.ym !== "number" || !strings(v.fichiers) || !strings(v.formules) || !Array.isArray(v.rows)) return null;
  for (const r of v.rows as unknown[]) {
    if (!Array.isArray(r) || r.length !== 7 || typeof r[0] !== "string" || typeof r[1] !== "string" || typeof r[2] !== "string" || typeof r[3] !== "number" || typeof r[4] !== "number" || (r[5] !== 0 && r[5] !== 1 && r[5] !== 2) || typeof r[6] !== "number") return null;
  }
  return { succ: v.succ, ym: v.ym, maj: typeof v.maj === "string" ? v.maj : "", fichiers: v.fichiers, formules: v.formules, rows: v.rows as CaarFichierRow[] };
}

interface Cnt {
  n: number;
  allo: number;
}
interface Presence {
  full: Map<string, Cnt>;
  illegible: Map<string, Cnt>;
  byPolice: Map<string, Cnt>;
}
const bump = (map: Map<string, Cnt>, key: string, allo: number): void => {
  const cur = map.get(key);
  if (cur) {
    cur.n++;
    cur.allo += allo;
  } else map.set(key, { n: 1, allo });
};
const newPresence = (): Presence => ({ full: new Map(), illegible: new Map(), byPolice: new Map() });
const addTo = (p: Presence, police: string, immat: string, allo: number): void => {
  const bp = policeBase(police);
  bump(p.byPolice, bp, allo);
  if (legible(immat)) bump(p.full, keyOf(police, immat), allo);
  else bump(p.illegible, bp, allo);
};
const countIn = (p: Presence | undefined, police: string, immat: string): Cnt => {
  if (!p) return { n: 0, allo: 0 };
  const bp = policeBase(police);
  if (!legible(immat)) return p.byPolice.get(bp) ?? { n: 0, allo: 0 };
  const full = p.full.get(keyOf(police, immat));
  const ill = p.illegible.get(bp);
  return { n: (full?.n ?? 0) + (ill?.n ?? 0), allo: (full?.allo ?? 0) + (ill?.allo ?? 0) };
};
/** Police de l'avance présente dans la régularisation du même mois (immatriculation illisible : comparaison au nombre de lignes de la police). */
const presentIn = (reg: Presence, baseM: Presence | undefined, police: string, immat: string): boolean => {
  const bp = policeBase(police);
  const regN = reg.byPolice.get(bp)?.n ?? 0;
  const baseN = baseM?.byPolice.get(bp)?.n ?? 1;
  if (legible(immat)) return reg.full.has(keyOf(police, immat)) || ((reg.illegible.get(bp)?.n ?? 0) > 0 && regN >= baseN);
  return regN > 0 && regN >= baseN;
};

interface BaseGroup {
  row: CaarBaseRow;
  net: number;
  allo: number;
  neg: boolean;
}

/**
 * Croise la production facturée à l'avance et les fichiers de régularisation conservés d'une succursale.
 * Une police de l'avance absente de la régularisation du même mois est ANNULÉE (prime nette ≤ 0 ou annulation en régularisation),
 * REPORTÉE (régularisation d'un mois postérieur avec plus de lignes que l'avance de ces mois, ou avance d'un mois suivant avec la même part ALLO),
 * REPORTÉE PROBABLE (part ALLO différente), sinon INTROUVABLE. Les sinistres utilisent la clé « police | immatriculation » de la régularisation.
 */
export function croiserCaarPolices(succ: CaarSucc, base: readonly CaarBaseRow[], forms: readonly string[], fichiers: readonly CaarFichier[], sin: Set<string> | null, filter: { ym?: number | null; agence?: string } = {}): CaarPolicesSucc {
  const moisRegul = [...new Set(fichiers.map((f) => f.ym))].sort((a, b) => a - b);
  const wanted = filter.ym ? [filter.ym] : moisRegul;
  const regulBy = new Map<number, Array<{ r: CaarFichierRow; formule: string }>>();
  for (const f of fichiers) {
    const list = regulBy.get(f.ym) ?? [];
    for (const r of f.rows) list.push({ r, formule: f.formules[r[3]] ?? "" });
    regulBy.set(f.ym, list);
  }
  const regulPresence = new Map<number, Presence>();
  const regulAnnul = new Set<string>();
  for (const [m, list] of regulBy) {
    const p = newPresence();
    for (const { r } of list) {
      if (r[5] !== 1) addTo(p, r[1], r[2], r[4]);
      else regulAnnul.add(legible(r[2]) ? keyOf(r[1], r[2]) : `${policeBase(r[1])}|`);
    }
    regulPresence.set(m, p);
  }
  const baseByMonth = new Map<number, CaarBaseRow[]>();
  const basePresence = new Map<number, Presence>();
  for (const r of base) {
    if (r[7] !== 1) continue;
    baseByMonth.set(r[0], [...(baseByMonth.get(r[0]) ?? []), r]);
    const p = basePresence.get(r[0]) ?? newPresence();
    addTo(p, r[3], r[5], r[10]);
    basePresence.set(r[0], p);
  }
  const isSin = (police: string, immat: string): boolean | null => (sin ? sin.has(keyOf(police, immat)) : null);
  const agMatch = (code: string): boolean => !filter.agence || filter.agence === code;
  const absentes: CaarPoliceRow[] = [];
  const annulees: CaarPoliceRow[] = [];
  const sinistrees: CaarPoliceRow[] = [];
  const moisSansRegul: number[] = [];
  const seen = { abs: new Set<string>(), ann: new Set<string>(), sin: new Set<string>() };
  const pushUnique = (list: CaarPoliceRow[], set: Set<string>, row: CaarPoliceRow): void => {
    const k = `${row.ym}|${row.agence}|${row.police}|${immatNorm(row.immat)}`;
    if (set.has(k)) return;
    set.add(k);
    list.push(row);
  };
  const make = (agence: string, ym: number, police: string, immat: string, formule: string, allo: number, source: "base" | "regul", annulee: boolean): CaarPoliceRow => ({ succ, agence, ym, police: policeBase(police), immat, formule, allo: r2(allo), source, statut: "", reapparition: [], reapparitionSource: "", annulee, remarque: "", sinistre: isSin(police, immat) });
  for (const m of wanted) {
    const regulM = regulPresence.get(m);
    const baseRows = baseByMonth.get(m) ?? [];
    const groups = new Map<string, BaseGroup>();
    for (const r of baseRows) {
      if (!agMatch(r[1])) continue;
      const k = `${r[1]}|${legible(r[5]) ? keyOf(r[3], r[5]) : `${policeBase(r[3])}|`}`;
      const g = groups.get(k) ?? { row: r, net: 0, allo: 0, neg: false };
      g.net += r[8];
      g.allo += r[10];
      if (r[8] < 0) g.neg = true;
      groups.set(k, g);
    }
    if (!regulM) {
      if (baseRows.length || filter.ym) moisSansRegul.push(m);
    } else {
      const baseM = basePresence.get(m);
      const laterRegul = [...regulPresence.keys()].filter((mm) => mm > m).sort((a, b) => a - b);
      const laterBase = [...basePresence.keys()].filter((mm) => mm > m).sort((a, b) => a - b);
      for (const g of groups.values()) {
        const r = g.row;
        if (presentIn(regulM, baseM, r[3], r[5])) continue;
        const annulKey = legible(r[5]) ? keyOf(r[3], r[5]) : `${policeBase(r[3])}|`;
        const annule = (g.neg && g.net <= 0) || regulAnnul.has(annulKey);
        const row = make(r[1], m, r[3], r[5], forms[r[6]] ?? "", g.allo, "base", annule);
        const regulMonths = laterRegul.filter((mm) => countIn(regulPresence.get(mm), r[3], r[5]).n > 0);
        const regulLines = regulMonths.reduce((n, mm) => n + countIn(regulPresence.get(mm), r[3], r[5]).n, 0);
        const baseLines = laterBase.reduce((n, mm) => n + countIn(basePresence.get(mm), r[3], r[5]).n, 0);
        const baseMonths = laterBase.filter((mm) => countIn(basePresence.get(mm), r[3], r[5]).n > 0);
        if (regulLines > baseLines) {
          row.statut = "REPORTEE";
          row.reapparition = regulMonths;
          row.reapparitionSource = "regul";
        } else if (annule) row.statut = "ANNULEE";
        else if (!regulMonths.length && baseMonths.length) {
          row.statut = baseMonths.some((mm) => Math.abs(countIn(basePresence.get(mm), r[3], r[5]).allo - g.allo) < 0.005) ? "REPORTEE" : "REPORTEE_PROBABLE";
          row.reapparition = baseMonths;
          row.reapparitionSource = "base";
        } else {
          row.statut = "INTROUVABLE";
          if (g.neg) row.remarque = CAAR_REMARQUE_FORMULE;
        }
        pushUnique(absentes, seen.abs, row);
      }
    }
    for (const { r, formule } of regulBy.get(m) ?? []) {
      if (!agMatch(r[0])) continue;
      const row = make(r[0], m, r[1], r[2], formule, r[4], "regul", r[5] === 1);
      if (r[5] === 1) pushUnique(annulees, seen.ann, row);
      if (r[5] !== 2) pushUnique(sinistrees, seen.sin, row);
    }
    for (const g of groups.values()) {
      if (g.neg && g.net <= 0) pushUnique(annulees, seen.ann, make(g.row[1], m, g.row[3], g.row[5], forms[g.row[6]] ?? "", g.row[10], "base", true));
    }
  }
  for (const row of absentes) pushUnique(sinistrees, seen.sin, row);
  const order = (a: CaarPoliceRow, b: CaarPoliceRow): number => (a.agence < b.agence ? -1 : a.agence > b.agence ? 1 : 0) || a.ym - b.ym || (a.police < b.police ? -1 : a.police > b.police ? 1 : 0);
  absentes.sort(order);
  annulees.sort(order);
  const sinOnly = sinistrees.filter((x) => x.sinistre === true).sort(order);
  return { succ, moisRegul, moisSansRegul, absentes, annulees, sinistrees: sinOnly, annuleesSinistre: annulees.filter((x) => x.sinistre === true) };
}

/** Ventile le résultat d'une succursale par agence. */
export function compterCaarParAgence(r: CaarPolicesSucc): CaarAgenceCount[] {
  const map = new Map<string, CaarAgenceCount>();
  const at = (x: CaarPoliceRow): CaarAgenceCount => {
    const cur = map.get(x.agence) ?? { succ: r.succ, agence: x.agence, absentes: 0, reportees: 0, reporteesProbables: 0, annulees: 0, introuvables: 0, annuleesTotal: 0, sinistrees: 0, annuleesSinistre: 0 };
    map.set(x.agence, cur);
    return cur;
  };
  for (const x of r.absentes) {
    const c = at(x);
    c.absentes++;
    if (x.statut === "REPORTEE") c.reportees++;
    else if (x.statut === "REPORTEE_PROBABLE") c.reporteesProbables++;
    else if (x.statut === "ANNULEE") c.annulees++;
    else c.introuvables++;
  }
  for (const x of r.annulees) at(x).annuleesTotal++;
  for (const x of r.sinistrees) at(x).sinistrees++;
  for (const x of r.annuleesSinistre) at(x).annuleesSinistre++;
  return [...map.values()].sort((a, b) => (a.agence < b.agence ? -1 : 1));
}

/** Ne garde que les polices non retrouvées du statut demandé (le filtre ne s'applique pas aux listes annulées / sinistrées). */
export function filtrerCaarStatut(r: CaarPolicesSucc, statut: CaarStatut | ""): CaarPolicesSucc {
  return statut ? { ...r, absentes: r.absentes.filter((x) => x.statut === statut) } : r;
}

/** Libellé court d'un mois AAAAMM. */
export const caarMoisLabel = (ym: number): string => ymLabel(ym);

/** Libellé d'une succursale. */
export const caarSuccLabel = (s: string): string => (CAAR_LABELS as Record<string, string>)[s] ?? s;
