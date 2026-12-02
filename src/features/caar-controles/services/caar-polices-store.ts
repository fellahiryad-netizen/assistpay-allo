import { requireAccess } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { CAAR_SUCCURSALES, ymKey, type CaarBaseRow, type CaarRegulIndex, type CaarRegulSin, type CaarSucc } from "@/features/caar-regul/services/caar-regul-engine";
import { caarFichierKey, caarFichierPrefix, compterCaarParAgence, croiserCaarPolices, filtrerCaarStatut, fusionnerCaarFichier, lireCaarFichier, type CaarFichier, type CaarPolicesBlock, type CaarPolicesQuery, type CaarPolicesView } from "@/features/caar-controles/services/caar-polices";
import { logAction } from "@/features/journal/services/journal-service";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@/types";
import { todayIso } from "@/utils/dates";

/* Conservation et exploitation des polices des fichiers de régularisation CAAR (réglages « caarregul:fichier:SUCC:AAAA-MM »). */

const MAX_LIGNES_MOIS = 200000;
const isSucc = (s: string): s is CaarSucc => (CAAR_SUCCURSALES as readonly string[]).includes(s);

async function read<T>(key: string): Promise<T | null> {
  const row = await db.setting.findUnique({ where: { key } });
  return row ? (row.value as T) : null;
}

/** Résultat de la conservation. */
export interface CaarFichiersSaved {
  lignes: number;
  conserves: string[];
}

/** Conserve les polices d'un mois de régularisation CAAR (fusion par nom de fichier ; `suite` : lot suivant d'un même chargement). */
export async function saveCaarFichiers(actor: AuthUser, fichiers: CaarFichier[], opts: { suite?: boolean } = {}): Promise<ActionResult<CaarFichiersSaved>> {
  const guard = requireAccess(actor, "FCLI", "EDIT");
  if (!guard.success) return guard;
  try {
    let lignes = 0;
    const conserves: string[] = [];
    for (const f of fichiers) {
      if (!isSucc(f.succ)) return fail("Succursale inconnue.", "VALIDATION");
      const key = caarFichierKey(f.succ, f.ym);
      const fusion = fusionnerCaarFichier(lireCaarFichier(await read<unknown>(key)), f, Boolean(opts.suite));
      if (fusion.fichier.rows.length > MAX_LIGNES_MOIS) return fail("Trop de lignes de polices pour un même mois.", "VALIDATION");
      const value = JSON.parse(JSON.stringify({ ...fusion.fichier, maj: todayIso() })) as never;
      await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
      lignes += f.rows.length;
      conserves.push(...fusion.conserves);
      await logAction(actor, "Régul CAAR : polices du fichier conservées", `${f.succ} ${ymKey(f.ym)} : ${f.rows.length} lignes (${f.fichiers.join(", ")})${opts.suite ? " [suite]" : ""}`);
    }
    return ok({ lignes, conserves: [...new Set(conserves)] });
  } catch (error) {
    console.error("[caar-regul] polices conservées :", error);
    return fail("Les polices du fichier de régularisation n'ont pas pu être conservées.", "DATABASE");
  }
}

/** Croise, pour une succursale (ou toutes), la production facturée à l'avance et les polices de régularisation conservées. Lecture seule. */
export async function caarPolices(actor: AuthUser, query: CaarPolicesQuery): Promise<ActionResult<CaarPolicesView>> {
  const guard = requireAccess(actor, "FCLI");
  if (!guard.success) return guard;
  if (query.succ && !isSucc(query.succ)) return fail("Succursale inconnue.", "VALIDATION");
  const list: CaarSucc[] = query.succ && isSucc(query.succ) ? [query.succ] : [...CAAR_SUCCURSALES];
  try {
    const [sin, index] = await Promise.all([read<CaarRegulSin>("caarregul:sinistres"), read<CaarRegulIndex>("caarregul:index")]);
    const sinSet = sin ? new Set(sin.keys) : null;
    const blocks: CaarPolicesBlock[] = [];
    const sansRegul: string[] = [];
    for (const succ of list) {
      const [fichierRows, baseRows] = await Promise.all([
        db.setting.findMany({ where: { key: { startsWith: caarFichierPrefix(succ) } } }),
        db.setting.findMany({ where: { key: { startsWith: `caarregul:base:${succ}:` } } }),
      ]);
      const fichiers = fichierRows.map((r: { value: unknown }) => lireCaarFichier(r.value)).filter((f: CaarFichier | null): f is CaarFichier => f !== null);
      if (!fichiers.length) {
        sansRegul.push(succ);
        continue;
      }
      const base = baseRows.flatMap((r: { value: unknown }) => (Array.isArray(r.value) ? (r.value as CaarBaseRow[]) : []));
      const result = filtrerCaarStatut(croiserCaarPolices(succ, base, index?.forms ?? [], fichiers, sinSet, { ym: query.ym, agence: query.agence }), query.statut);
      blocks.push({ result, agences: compterCaarParAgence(result) });
    }
    return ok({ blocks, sinLoaded: Boolean(sinSet), sansRegul });
  } catch (error) {
    console.error("[caar-regul] polices non retrouvées :", error);
    return fail("Le contrôle des polices n'a pas pu être calculé.", "DATABASE");
  }
}
