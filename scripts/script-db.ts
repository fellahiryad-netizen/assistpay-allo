import "dotenv/config";
import { z } from "zod";
import { PrismaClient } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/create-prisma";

/** Variables nécessaires aux scripts d'administration (lancés hors de Next.js). */
const scriptEnv = z.object({ DATABASE_URL: z.string().url("DATABASE_URL manquante ou invalide dans .env") }).parse(process.env);

/** Client Prisma pour les scripts en ligne de commande. */
export function createScriptClient(): PrismaClient {
  return createPrismaClient({ connectionString: scriptEnv.DATABASE_URL });
}
