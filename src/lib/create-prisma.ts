import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient as MysqlPrismaClient } from "@/generated/prisma-mysql/client";
import { PrismaClient } from "@/generated/prisma/client";
import { databaseDialect, mysqlPoolConfig } from "@/lib/database-url";
import { normalizeStringLists, rewriteQueryArgs } from "@/lib/db-compat";

/** Journal Prisma : avertissements en développement, erreurs seulement en production. */
export type PrismaLogLevel = "warn" | "error";

/** Options de création du client, communes à l'application et aux scripts. */
export interface CreatePrismaOptions {
  connectionString: string;
  log?: PrismaLogLevel[];
}

/** Client PostgreSQL, ou client MySQL présenté sous le même type (modèles identiques). */
function instantiate(options: CreatePrismaOptions): PrismaClient {
  const log = options.log ?? ["error"];
  if (databaseDialect(options.connectionString) === "mysql") {
    const adapter = new PrismaMariaDb(mysqlPoolConfig(options.connectionString));
    return new MysqlPrismaClient({ adapter, log }) as unknown as PrismaClient;
  }
  const adapter = new PrismaPg({ connectionString: options.connectionString });
  return new PrismaClient({ adapter, log });
}

/**
 * Crée le client Prisma du moteur indiqué par l'URL, avec la couche de compatibilité :
 * listes JSON lues en `string[]`, filtres `has` / `isEmpty`, recherches insensibles à la casse sous MySQL.
 */
export function createPrismaClient(options: CreatePrismaOptions): PrismaClient {
  const dialect = databaseDialect(options.connectionString);
  const client = instantiate(options);
  return client.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const rewritten = rewriteQueryArgs(args, dialect === "mysql");
          const result = await query(rewritten as typeof args);
          return normalizeStringLists(result) as typeof result;
        },
      },
    },
  }) as unknown as PrismaClient;
}
