import { db } from "@/lib/db";
import { egressTopSql, egressTotalsSql, egressWidthSql } from "@/lib/sql-dialect";
import { requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { dailyRows, estimateBytes, readSnapshots, withSnapshot, type EgressDay } from "@/features/monitoring/lib/egress";
import { fail, ok, type ActionResult } from "@/types";
import { toIsoDate } from "@/utils/dates";

const SNAPSHOT_KEY = "monitoring:egress";

/** Requête de lecture la plus gourmande en lignes. */
export interface EgressQuery {
  query: string;
  calls: number;
  rows: number;
}

/** Estimation de ce que la base envoie au CRM (l'« Egress » côté base de données). */
export interface EgressView {
  /** Lignes lues depuis la dernière remise à zéro des statistiques de la base. */
  totalRows: number;
  totalCalls: number;
  /** Taille moyenne d'une ligne stockée, en octets (sert à passer des lignes aux octets). */
  avgRowBytes: number;
  totalBytes: number;
  daily: Array<EgressDay & { bytes: number }>;
  last7Bytes: number;
  last30Bytes: number;
  top: EgressQuery[];
  /** Jours de relevés disponibles (les courbes se remplissent au fil des visites de la page). */
  snapshotDays: number;
}

interface TotalRow {
  n: bigint;
  calls: bigint;
}
interface TopRow {
  q: string;
  calls: bigint;
  n: bigint;
}
interface WidthRow {
  w: number | null;
}

/**
 * Estimation de l'Egress de la base : lignes lues par les requêtes de lecture × taille moyenne d'une ligne.
 * PostgreSQL : `pg_stat_statements`. MySQL / MariaDB : `performance_schema`. Un relevé du compteur est enregistré une fois par jour.
 * Ce n'est pas le chiffre facturé par Supabase : il se lit sur son tableau de bord. Réservé aux administrateurs.
 */
export async function getEgress(actor: AuthUser): Promise<ActionResult<EgressView>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  try {
    const [totals, top, widths, setting] = await Promise.all([
      db.$queryRaw<TotalRow[]>(egressTotalsSql()),
      db.$queryRaw<TopRow[]>(egressTopSql()),
      db.$queryRaw<WidthRow[]>(egressWidthSql()),
      db.setting.findUnique({ where: { key: SNAPSHOT_KEY } }),
    ]);
    const totalRows = Number(totals[0]?.n ?? 0);
    const avgRowBytes = Math.round(widths[0]?.w ?? 0);
    const today = toIsoDate(new Date()) ?? "";
    const snaps = withSnapshot(readSnapshots(setting?.value), today, totalRows);
    await db.setting.upsert({ where: { key: SNAPSHOT_KEY }, create: { key: SNAPSHOT_KEY, value: { snaps } }, update: { value: { snaps } } });
    const daily = dailyRows(snaps, today, 30).map((day) => ({ ...day, bytes: estimateBytes(day.rows, avgRowBytes) }));
    const sum = (items: Array<{ bytes: number }>): number => items.reduce((total, item) => total + item.bytes, 0);
    return ok({
      totalRows,
      totalCalls: Number(totals[0]?.calls ?? 0),
      avgRowBytes,
      totalBytes: estimateBytes(totalRows, avgRowBytes),
      daily,
      last7Bytes: sum(daily.slice(-7)),
      last30Bytes: sum(daily),
      top: top.map((row) => ({ query: row.q, calls: Number(row.calls), rows: Number(row.n) })),
      snapshotDays: Object.keys(snaps).length,
    });
  } catch (error) {
    console.error("[monitoring] egress :", error);
    return fail("L'estimation de l'Egress n'a pas pu être calculée.", "DATABASE");
  }
}
