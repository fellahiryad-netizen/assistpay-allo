import { z } from "zod";
import { db } from "@/lib/db";
import { sinSummarySql } from "@/lib/sql-dialect";

/** Résumé d'une base sinistres (CAAT) ou activité (CAAR), sans la liste des clés. */
export interface SinSummary {
  jusqua: string;
  maj: string;
  dossiers: number;
  cles: number;
}

interface SinMeta {
  jusqua: string;
  maj: string;
  dossiers: number;
}

interface SinRow {
  meta: SinMeta | string;
  cles: number;
}

const sinMetaSchema = z.object({ jusqua: z.string(), maj: z.string(), dossiers: z.number() });

/** Décode le JSON renvoyé par MySQL (parfois en texte) ou déjà objet sous PostgreSQL. */
function readMeta(value: SinMeta | string): SinMeta {
  const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
  return sinMetaSchema.parse(parsed);
}

/** Lit le résumé d'une base de clés : le nombre de clés est compté en SQL, la liste (plusieurs centaines de Ko) n'est pas transférée. */
export async function readSinSummary(key: string): Promise<SinSummary | null> {
  const rows = await db.$queryRaw<SinRow[]>(sinSummarySql(key));
  const row = rows[0];
  if (!row) return null;
  const meta = readMeta(row.meta);
  return { jusqua: meta.jusqua, maj: meta.maj, dossiers: meta.dossiers, cles: Number(row.cles) };
}
