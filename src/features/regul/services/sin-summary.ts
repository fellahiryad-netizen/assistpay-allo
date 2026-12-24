import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** Résumé d'une base sinistres (CAAT) ou activité (CAAR), sans la liste des clés. */
export interface SinSummary {
  jusqua: string;
  maj: string;
  dossiers: number;
  cles: number;
}

interface SinRow {
  meta: { jusqua: string; maj: string; dossiers: number };
  cles: number;
}

/** Lit le résumé d'une base de clés : le nombre de clés est compté par PostgreSQL, la liste (plusieurs centaines de Ko) n'est pas transférée. */
export async function readSinSummary(key: string): Promise<SinSummary | null> {
  const rows = await db.$queryRaw<SinRow[]>(Prisma.sql`SELECT "value" - 'keys' AS meta, jsonb_array_length("value" -> 'keys')::int AS cles FROM "Setting" WHERE "key" = ${key}`);
  const row = rows[0];
  return row ? { jusqua: row.meta.jusqua, maj: row.meta.maj, dossiers: row.meta.dossiers, cles: Number(row.cles) } : null;
}
