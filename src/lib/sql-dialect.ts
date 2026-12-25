import { Prisma } from "@/generated/prisma/client";
import { databaseDialect, type DatabaseDialect } from "@/lib/database-url";
import { env } from "@/lib/env";

/** Moteur de la connexion courante. */
export function currentDialect(): DatabaseDialect {
  return databaseDialect(env.DATABASE_URL);
}

/** Totaux mensuels des factures réglées (tableau de bord). */
export function monthlySettledSql(firstMonth: string, sens: readonly string[], includePayroll: boolean): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT DATE_FORMAT(\`dateOperation\`, '%Y-%m') AS month,
             CAST(\`sens\` AS CHAR) AS sens,
             COALESCE(SUM(\`montant\`), 0) AS total
      FROM \`Invoice\`
      WHERE \`status\` = 'REGLE'
        AND \`dateOperation\` >= ${firstMonth}
        AND \`sens\` IN (${Prisma.join(sens)})
        AND (${includePayroll} OR \`payroll\` = false)
      GROUP BY 1, 2`;
  }
  return Prisma.sql`
    SELECT to_char(date_trunc('month', "dateOperation"), 'YYYY-MM') AS month,
           "sens"::text AS sens,
           COALESCE(SUM("montant"), 0)::float8 AS total
    FROM "Invoice"
    WHERE "status" = 'REGLE'
      AND "dateOperation" >= ${firstMonth}::date
      AND "sens"::text = ANY(${sens})
      AND (${includePayroll} OR "payroll" = false)
    GROUP BY 1, 2`;
}

/** Résumé d'un réglage JSON sans la liste `keys`. */
export function sinSummarySql(key: string): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT JSON_REMOVE(\`value\`, '$.keys') AS meta,
             COALESCE(JSON_LENGTH(JSON_EXTRACT(\`value\`, '$.keys')), 0) AS cles
      FROM \`Setting\`
      WHERE \`key\` = ${key}`;
  }
  return Prisma.sql`SELECT "value" - 'keys' AS meta, jsonb_array_length("value" -> 'keys')::int AS cles FROM "Setting" WHERE "key" = ${key}`;
}

/** Taille totale de la base, en octets. */
export function databaseSizeSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`SELECT COALESCE(SUM(data_length + index_length), 0) AS size FROM information_schema.tables WHERE table_schema = DATABASE()`;
  }
  return Prisma.sql`SELECT pg_database_size(current_database())::bigint AS size`;
}

/** Taille et nombre de lignes des tables utilisateur. */
export function tableUsageSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT table_name AS name,
             CAST(data_length + index_length AS UNSIGNED) AS bytes,
             CAST(table_rows AS UNSIGNED) AS "rows"
      FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
      ORDER BY (data_length + index_length) DESC
      LIMIT 12`;
  }
  return Prisma.sql`SELECT relname AS name, pg_total_relation_size(relid)::bigint AS bytes, n_live_tup::bigint AS rows FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 12`;
}

/** Nombre de connexions ouvertes sur la base courante. */
export function connectionCountSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`SELECT CAST(COUNT(*) AS SIGNED) AS n FROM information_schema.processlist WHERE db = DATABASE()`;
  }
  return Prisma.sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()`;
}

/** Plafond de connexions du serveur. */
export function maxConnectionsSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`SELECT CAST(@@max_connections AS SIGNED) AS n`;
  }
  return Prisma.sql`SELECT setting::int AS n FROM pg_settings WHERE name = 'max_connections'`;
}

/** Nombre d'écritures du journal par jour, fuseau Africa/Algiers (UTC+1, sans heure d'été). */
export function journalDailySql(since: Date): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT DATE_FORMAT(DATE_ADD(\`at\`, INTERVAL 1 HOUR), '%Y-%m-%d') AS day, CAST(COUNT(*) AS SIGNED) AS n
      FROM \`JournalEntry\`
      WHERE \`at\` >= ${since}
      GROUP BY 1`;
  }
  return Prisma.sql`SELECT to_char(("at" AT TIME ZONE 'Africa/Algiers')::date, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM "JournalEntry" WHERE "at" >= ${since} GROUP BY 1`;
}

/** Totaux des lectures (PostgreSQL `pg_stat_statements`, MySQL `performance_schema`). */
export function egressTotalsSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT COALESCE(SUM(SUM_ROWS_SENT), 0) AS n, COALESCE(SUM(COUNT_STAR), 0) AS calls
      FROM performance_schema.events_statements_summary_by_digest
      WHERE SCHEMA_NAME = DATABASE() AND DIGEST_TEXT LIKE 'SELECT%'`;
  }
  return Prisma.sql`SELECT coalesce(sum(rows), 0)::bigint AS n, coalesce(sum(calls), 0)::bigint AS calls FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) AND query ILIKE 'select%'`;
}

/** Lectures les plus gourmandes en lignes. */
export function egressTopSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT LEFT(DIGEST_TEXT, 150) AS q, COUNT_STAR AS calls, SUM_ROWS_SENT AS n
      FROM performance_schema.events_statements_summary_by_digest
      WHERE SCHEMA_NAME = DATABASE() AND DIGEST_TEXT LIKE 'SELECT%'
      ORDER BY SUM_ROWS_SENT DESC
      LIMIT 8`;
  }
  return Prisma.sql`SELECT left(regexp_replace(query, '[[:space:]]+', ' ', 'g'), 150) AS q, calls::bigint AS calls, rows::bigint AS n FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) AND query ILIKE 'select%' ORDER BY rows DESC LIMIT 8`;
}

/** Taille moyenne d'une ligne stockée. */
export function egressWidthSql(): Prisma.Sql {
  if (currentDialect() === "mysql") {
    return Prisma.sql`
      SELECT (SUM(data_length) / NULLIF(SUM(table_rows), 0)) AS w
      FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`;
  }
  return Prisma.sql`SELECT (sum(pg_relation_size(relid))::float8 / nullif(sum(n_live_tup), 0)) AS w FROM pg_stat_user_tables`;
}
