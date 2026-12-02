import { CAAR_SUCCURSALES, CAAR_TAUX, ymKey, type CaarRegulIndex, type CaarRegulSaved } from "@/features/caar-regul/services/caar-regul-engine";

/* Contrôle qualité des régularisations CAAR enregistrées : fonction pure, aucune règle de calcul modifiée. */

/** Ligne du contrôle qualité. */
export interface CaarCtrlRow {
  s: string;
  ym: number;
  regule: number;
  avance: number;
  pa: number;
  base: number;
  gap: number;
  pct: number;
  fl: string[];
  top: string;
  fact: string;
  /** Part ALLO 47 % de production en jeu (écart négatif), TVA comprise. */
  impact: number;
}

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/** Rapproche chaque régularisation enregistrée de la production en base : écart, avance atypique, arithmétique, facture d'avance, lignes décalées. */
export function caarCtrlRows(idx: CaarRegulIndex | null, saved: Record<string, CaarRegulSaved>): CaarCtrlRow[] {
  const baseOf = (s: string, ym: number, fallback: number): number => idx?.mois?.[s]?.[ymKey(ym)]?.allo ?? fallback;
  const out: CaarCtrlRow[] = [];
  for (const v of Object.values(saved)) {
    if (!v?.succ || !v.ym) continue;
    const base = baseOf(v.succ, v.ym, v.total);
    const gap = r2(v.regule - base);
    const pct = base ? gap / base : 0;
    const fl: string[] = [];
    if (v.pa < 0) fl.push("part ALLO négative");
    if (Math.abs(gap) >= 5000 && Math.abs(pct) >= 0.05) fl.push(gap < 0 ? "production absente du fichier de régularisation" : "production en plus dans le fichier de régularisation");
    if (base > 0 && v.avance > 0 && Math.abs(v.avance / (0.9 * base) - 1) > 0.03 && Math.abs(v.avance - 0.9 * base) > 3000) fl.push(`avance atypique (90 % = ${Math.round(0.9 * base).toLocaleString("fr-FR")})`);
    const ecart = v.regule - v.avance;
    const tva = ecart * CAAR_TAUX.tva;
    if (Math.abs(ecart - v.ecart) > 0.05 || Math.abs(tva - v.tva) > 0.05 || Math.abs(ecart + tva - v.pa) > 0.05) fl.push("arithmétique incohérente (écart, TVA ou part TTC)");
    if (!v.fact) fl.push("aucune facture d'avance rattachée");
    if (fl.length && base > 0) {
      const other = CAAR_SUCCURSALES.filter((t) => t !== v.succ).find((t) => {
        const b2 = idx?.mois?.[t]?.[ymKey(v.ym)]?.allo ?? 0;
        return b2 > 0 && Math.abs(v.regule - b2) / b2 < 0.0005 && Math.abs(v.regule - base) / base > 0.05;
      });
      if (other) fl.push(`montant régularisé = production de ${other} : lignes décalées ?`);
    }
    out.push({ s: v.succ, ym: v.ym, regule: v.regule, avance: v.avance, pa: v.pa, base, gap, pct, fl, top: v.top ?? "", fact: v.fact, impact: gap < 0 ? r2(-gap * (1 + CAAR_TAUX.tva)) : 0 });
  }
  return out.sort((a, b) => (b.fl.length ? 1 : 0) - (a.fl.length ? 1 : 0) || Math.abs(b.gap) - Math.abs(a.gap));
}
