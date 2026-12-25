/** Moteur SQL choisi à partir de DATABASE_URL. */
export type DatabaseDialect = "postgresql" | "mysql";

/**
 * Indique si l'URL désigne MySQL ou MariaDB (`mysql://` ou `mariadb://`).
 * Toute autre URL, y compris PostgreSQL et Supabase, reste sur le moteur PostgreSQL.
 */
export function isMysqlUrl(url: string): boolean {
  return /^(mysql|mariadb):/i.test(url.trim());
}

/** Moteur correspondant à une URL de connexion. */
export function databaseDialect(url: string): DatabaseDialect {
  return isMysqlUrl(url) ? "mysql" : "postgresql";
}

/** Schéma Prisma du moteur. */
export function prismaSchemaPath(url: string): string {
  return isMysqlUrl(url) ? "prisma/schema.mysql.prisma" : "prisma/schema.prisma";
}

/** Dossier des migrations du moteur. */
export function prismaMigrationsPath(url: string): string {
  return isMysqlUrl(url) ? "prisma/migrations-mysql" : "prisma/migrations";
}

/** Paramètres du pool MariaDB / MySQL extraits de `DATABASE_URL`. */
export interface MysqlPoolConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionLimit: number;
}

/**
 * Lit `mysql://` ou `mariadb://` et produit la configuration attendue par `@prisma/adapter-mariadb`.
 * Le schéma `mariadb:` est accepté : le pilote Node ne le reconnaît pas toujours dans l'URL brute.
 */
export function mysqlPoolConfig(url: string): MysqlPoolConfig {
  const parsed = new URL(url);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, "").split("/")[0] ?? "");
  return {
    host: parsed.hostname || "localhost",
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
    connectionLimit: 10,
  };
}
