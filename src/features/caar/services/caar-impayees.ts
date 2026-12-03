import { db } from "@/lib/db";
import { writeTableWorkbook } from "@/lib/spreadsheet";
import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { CAAR_SUCCURSALES, policeBase, ymKey } from "@/features/caar-regul/services/caar-regul-engine";
import { caarFichierPrefix, lireCaarFichier, type CaarFichier } from "@/features/caar-controles/services/caar-polices";
import { fail, ok, type ActionResult } from "@/types";
import { MONTHS_FR, todayIso } from "@/utils/dates";

/* Polices à « SORT » impayé des fichiers de production CAAR : exclues de l'avance 90 %, conservées ici pour être retrouvées dans la régularisation des 10 %.
   Lecture seule : aucun calcul de facture n'est modifié ni refait. */

/** Police impayée d'un fichier de production. */
export interface CaarImpayeeRow {
  succursale: string;
  periode: string;
  annee: number;
  mois: number;
  fichier: string;
  ligne: number;
  agence: string;
  police: string;
  nom: string;
  immat: string;
  formule: string;
  prime: number;
  /** Mois (AAAA-MM) du fichier de régularisation où la police réapparaît ; vide tant qu'elle n'est pas retrouvée. */
  retrouvee: string;
}

/** Synthèse par succursale. */
export interface CaarImpayeesSucc {
  succursale: string;
  n: number;
  prime: number;
  retrouvees: number;
}

/** Vue de l'onglet « Impayées ». */
export interface CaarImpayeesView {
  rows: CaarImpayeeRow[];
  synthese: CaarImpayeesSucc[];
}

const round2 = (value: number): number => Math.round(value * 100) / 100;
const asText = (value: unknown): string => (value === null || value === undefined ? "" : String(value));
const succKey = (name: string): string => name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

/** Polices impayées conservées, avec le suivi dans les fichiers de régularisation déjà chargés. */
export async function listImpayees(actor: AuthUser, filter: { succursale?: string } = {}): Promise<ActionResult<CaarImpayeesView>> {
  const guard = requireAccess(actor, "CAAR");
  if (!guard.success) return guard;
  try {
    const productions = await db.caarProduction.findMany({
      where: filter.succursale ? { succursale: { equals: filter.succursale, mode: "insensitive" } } : undefined,
      orderBy: [{ annee: "desc" }, { mois: "desc" }, { succursale: "asc" }],
      include: { chunks: { orderBy: { k: "asc" } } },
    });
    const regulParSucc = new Map<string, Map<string, number[]>>();
    for (const succ of CAAR_SUCCURSALES) {
      const settings = await db.setting.findMany({ where: { key: { startsWith: caarFichierPrefix(succ) } } });
      const polices = new Map<string, number[]>();
      for (const setting of settings) {
        const fichier: CaarFichier | null = lireCaarFichier(setting.value);
        if (!fichier) continue;
        for (const line of fichier.rows) {
          const key = policeBase(line[1]);
          if (!key) continue;
          const months = polices.get(key) ?? [];
          if (!months.includes(fichier.ym)) months.push(fichier.ym);
          polices.set(key, months);
        }
      }
      regulParSucc.set(succ, polices);
    }
    const rows: CaarImpayeeRow[] = [];
    for (const production of productions) {
      const polices = regulParSucc.get(succKey(production.succursale));
      const ymProd = production.annee * 100 + production.mois;
      for (const chunk of production.chunks) {
        if (!Array.isArray(chunk.rows)) continue;
        for (const raw of chunk.rows as unknown[]) {
          if (!Array.isArray(raw) || !asText(raw[11]).split(",").includes("IMPAYE")) continue;
          const police = asText(raw[2]);
          const months = (polices?.get(policeBase(police)) ?? []).filter((ym) => ym >= ymProd).sort((a, b) => a - b);
          rows.push({
            succursale: production.succursale,
            periode: `${MONTHS_FR[production.mois - 1] ?? production.mois} ${production.annee}`,
            annee: production.annee,
            mois: production.mois,
            fichier: production.fichier,
            ligne: Number(raw[0]) || 0,
            agence: asText(raw[1]),
            police,
            nom: asText(raw[3]),
            immat: asText(raw[4]),
            formule: asText(raw[7]),
            prime: round2(Number(raw[9]) || 0),
            retrouvee: months[0] ? ymKey(months[0]) : "",
          });
        }
      }
    }
    const bySucc = new Map<string, CaarImpayeesSucc>();
    for (const row of rows) {
      const entry = bySucc.get(row.succursale) ?? { succursale: row.succursale, n: 0, prime: 0, retrouvees: 0 };
      entry.n += 1;
      entry.prime = round2(entry.prime + row.prime);
      if (row.retrouvee) entry.retrouvees += 1;
      bySucc.set(row.succursale, entry);
    }
    return ok({ rows, synthese: [...bySucc.values()].sort((a, b) => a.succursale.localeCompare(b.succursale, "fr")) });
  } catch (error) {
    console.error("[caar] impayées :", error);
    return fail("Les polices impayées n'ont pas pu être lues.", "DATABASE");
  }
}

/** Classeur Excel des polices impayées (une feuille de synthèse, une feuille de détail). */
export async function exportImpayees(actor: AuthUser, filter: { succursale?: string } = {}): Promise<ActionResult<{ bytes: Uint8Array; name: string }>> {
  const guard = requireAccess(actor, "A_EXPORT", "EDIT");
  if (!guard.success) return guard;
  const view = await listImpayees(actor, filter);
  if (!view.success) return view;
  if (!view.data.rows.length) return fail("Aucune police impayée conservée pour cette sélection.", "NOT_FOUND");
  try {
    const bytes = await writeTableWorkbook([
      {
        name: "Impayées par succursale",
        header: ["Succursale", "Polices impayées", "Prime nette impayée", "Retrouvées en régul", "À suivre"],
        rows: view.data.synthese.map((s) => [s.succursale, s.n, s.prime, s.retrouvees, s.n - s.retrouvees]),
        amountCols: [2],
        totalLabel: "Total",
        sumCols: [1, 2, 3, 4],
      },
      {
        name: "Détail des impayées",
        header: ["Succursale", "Période", "Fichier", "Ligne", "Agence", "Police", "Assuré", "Immatriculation", "Formule", "Prime nette", "Retrouvée en régul (mois)"],
        rows: view.data.rows.map((r) => [r.succursale, r.periode, r.fichier, r.ligne, r.agence, r.police, r.nom, r.immat, r.formule, r.prime, r.retrouvee || "À suivre"]),
        amountCols: [9],
        totalLabel: "Total",
        sumCols: [9],
      },
    ]);
    return ok({ bytes, name: `Impayees_CAAR_${filter.succursale ? succKey(filter.succursale) : "TOUTES"}_${todayIso()}.xlsx` });
  } catch (error) {
    console.error("[caar] export impayées :", error);
    return fail("Le classeur n'a pas pu être créé.");
  }
}
