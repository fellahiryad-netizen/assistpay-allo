import { CAAR_SUCCURSALES } from "@/features/caar-regul/services/caar-regul-engine";
import type { CaarPolicesQuery } from "@/features/caar-controles/services/caar-polices";

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();

/** Lit et valide les paramètres d'URL ou de formulaire ; toute valeur inconnue est ignorée. */
export function parseCaarPolicesQuery(raw: Record<string, string | string[] | undefined>): CaarPolicesQuery {
  const succ = one(raw.succ);
  const statut = one(raw.statut);
  const ym = Number.parseInt(one(raw.ym), 10);
  return {
    succ: (CAAR_SUCCURSALES as readonly string[]).includes(succ) ? succ : "",
    agence: one(raw.agence).replace(/[^0-9A-Za-z]/g, "").toUpperCase().slice(0, 20),
    statut: statut === "REPORTEE" || statut === "REPORTEE_PROBABLE" || statut === "ANNULEE" || statut === "INTROUVABLE" ? statut : "",
    ym: Number.isFinite(ym) && ym >= 202001 && ym <= 209912 && ym % 100 >= 1 && ym % 100 <= 12 ? ym : null,
  };
}
