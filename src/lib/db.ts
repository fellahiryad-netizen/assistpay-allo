import "server-only";
import { PrismaClient } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/create-prisma";
import { env } from "@/lib/env";

/** Crée le client Prisma relié à PostgreSQL ou à MySQL / MariaDB, selon `DATABASE_URL`. */
function createClient(): PrismaClient {
  return createPrismaClient({
    connectionString: env.DATABASE_URL,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as { assistpayPrisma?: PrismaClient };

/** Client Prisma unique pour tout le processus (réutilisé entre les rechargements en développement). */
export const db: PrismaClient = globalForPrisma.assistpayPrisma ?? createClient();

if (env.NODE_ENV !== "production") globalForPrisma.assistpayPrisma = db;
