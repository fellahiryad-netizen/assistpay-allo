import { db } from "@/lib/db";
import { connectionCountSql, databaseSizeSql, journalDailySql, maxConnectionsSql, tableUsageSql } from "@/lib/sql-dialect";
import { requireAdmin } from "@/features/access/services/access-rules";
import type { AuthUser } from "@/features/access/types";
import { dailySeries, type DayCount } from "@/features/monitoring/lib/monitoring";
import { fail, ok, type ActionResult } from "@/types";
import { toIsoDate } from "@/utils/dates";

/** Taille d'une table de la base. */
export interface TableUsage {
  name: string;
  bytes: number;
  rows: number;
}

/** Activité d'un utilisateur sur 30 jours. */
export interface UserActivity {
  name: string;
  actions: number;
  lastAction: string | null;
}

/** Dernière connexion d'un compte. */
export interface UserLogin {
  name: string;
  email: string;
  profile: string;
  active: boolean;
  lastLoginAt: string | null;
}

/** Tout ce qu'affiche la page de monitoring. */
export interface MonitoringView {
  generatedAt: string;
  database: { bytes: number; latencyMs: number; connections: number; maxConnections: number; tables: TableUsage[] };
  volumes: Array<{ label: string; count: number }>;
  activity: { today: number; week: number; month: number; exports: number; daily: DayCount[]; users: UserActivity[] };
  logins: { last24h: number; last7d: number; accounts: UserLogin[] };
}

interface SizeRow {
  size: bigint;
}
interface TableRow {
  name: string;
  bytes: bigint;
  rows: bigint;
}
interface DayRow {
  day: string;
  n: number;
}
interface CountRow {
  n: number;
}

const DAY = 86_400_000;

/** Consommation du CRM : base de données, volumes, activité des utilisateurs et connexions. Réservé aux administrateurs. */
export async function getMonitoring(actor: AuthUser): Promise<ActionResult<MonitoringView>> {
  const guard = requireAdmin(actor);
  if (!guard.success) return guard;
  try {
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * DAY);
    const since7 = new Date(now.getTime() - 7 * DAY);
    const since24 = new Date(now.getTime() - DAY);
    const startedAt = Date.now();
    const sizeRows = await db.$queryRaw<SizeRow[]>(databaseSizeSql());
    const latencyMs = Date.now() - startedAt;
    const [tableRows, connRows, maxRows, dayRows, invoices, lines, requests, batches, journal, users, week, today, exportsCount, grouped, accounts] = await Promise.all([
      db.$queryRaw<TableRow[]>(tableUsageSql()),
      db.$queryRaw<CountRow[]>(connectionCountSql()),
      db.$queryRaw<CountRow[]>(maxConnectionsSql()),
      db.$queryRaw<DayRow[]>(journalDailySql(since30)),
      db.invoice.count(),
      db.bankStatementLine.count(),
      db.paymentRequest.count(),
      db.transferBatch.count(),
      db.journalEntry.count(),
      db.user.count({ where: { active: true } }),
      db.journalEntry.count({ where: { at: { gte: since7 } } }),
      db.journalEntry.count({ where: { at: { gte: new Date(`${toIsoDate(now)}T00:00:00+01:00`) } } }),
      db.journalEntry.count({ where: { at: { gte: since30 }, action: { contains: "xport", mode: "insensitive" } } }),
      db.journalEntry.groupBy({ by: ["userName"], where: { at: { gte: since30 } }, _count: { _all: true }, _max: { at: true }, orderBy: { _count: { userName: "desc" } }, take: 10 }),
      db.user.findMany({ select: { firstName: true, lastName: true, email: true, profile: true, active: true, lastLoginAt: true }, orderBy: [{ lastLoginAt: { sort: "desc", nulls: "last" } }, { lastName: "asc" }] }),
    ]);
    return ok({
      generatedAt: now.toISOString(),
      database: {
        bytes: Number(sizeRows[0]?.size ?? 0),
        latencyMs,
        connections: Number(connRows[0]?.n ?? 0),
        maxConnections: Number(maxRows[0]?.n ?? 0),
        tables: tableRows.map((row) => ({ name: row.name, bytes: Number(row.bytes), rows: Number(row.rows) })),
      },
      volumes: [
        { label: "Factures et lignes de paiement", count: invoices },
        { label: "Lignes du relevé bancaire", count: lines },
        { label: "Demandes de paiement", count: requests },
        { label: "Envois de virements", count: batches },
        { label: "Lignes du journal", count: journal },
        { label: "Utilisateurs actifs", count: users },
      ],
      activity: {
        today,
        week,
        month: dayRows.reduce((sum, row) => sum + Number(row.n), 0),
        exports: exportsCount,
        daily: dailySeries(
          dayRows.map((row) => ({ day: row.day, count: Number(row.n) })),
          toIsoDate(now) ?? "",
          30,
        ),
        users: grouped.map((row) => ({ name: row.userName || "—", actions: row._count._all, lastAction: row._max.at ? row._max.at.toISOString() : null })),
      },
      logins: {
        last24h: accounts.filter((account) => account.lastLoginAt && account.lastLoginAt >= since24).length,
        last7d: accounts.filter((account) => account.lastLoginAt && account.lastLoginAt >= since7).length,
        accounts: accounts.map((account) => ({
          name: `${account.firstName} ${account.lastName}`.trim() || account.email,
          email: account.email,
          profile: account.profile,
          active: account.active,
          lastLoginAt: account.lastLoginAt ? account.lastLoginAt.toISOString() : null,
        })),
      },
    });
  } catch (error) {
    console.error("[monitoring] :", error);
    return fail("Les mesures n'ont pas pu être chargées.", "DATABASE");
  }
}
