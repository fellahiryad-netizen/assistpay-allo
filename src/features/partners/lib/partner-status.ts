/** Arrêt d'un partenaire (résiliation, non-renouvellement…). L'historique reste intact : seul ce statut change. */
export interface PartnerStop {
  /** Date d'arrêt `AAAA-MM-JJ`. */
  date: string;
  /** Motif libre. */
  motif: string;
  /** Qui l'a enregistré. */
  par: string;
  /** Quand (ISO). */
  le: string;
}

/** Partenaires arrêtés, par clé de partenaire (« MLA », « CAAT »…). */
export type PartnerStops = Record<string, PartnerStop>;

const isoDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Relit les arrêts enregistrés (tolérant : une entrée illisible est ignorée). */
export function parsePartnerStops(value: unknown): PartnerStops {
  const out: PartnerStops = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (!isoDate(item.date)) continue;
    out[key] = { date: item.date, motif: typeof item.motif === "string" ? item.motif : "", par: typeof item.par === "string" ? item.par : "", le: typeof item.le === "string" ? item.le : "" };
  }
  return out;
}

/** Le partenaire est-il arrêté à cette date (inclus) ? Sans date, vrai dès qu'un arrêt est enregistré. */
export function isStopped(stops: PartnerStops, key: string, on?: string): boolean {
  const stop = stops[key];
  if (!stop) return false;
  return on ? on >= stop.date : true;
}

/** Message d'information sur l'arrêt d'un partenaire. */
export function stopNotice(key: string, stop: PartnerStop): string {
  const [y, m, d] = stop.date.split("-");
  return `Partenaire ${key} arrêté depuis le ${d}/${m}/${y}${stop.motif ? ` (${stop.motif})` : ""}.`;
}
