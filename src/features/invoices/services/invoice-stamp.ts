import { db } from "@/lib/db";

/** Durée maximale de réutilisation d'un résultat, même si rien ne semble avoir changé (corrections faites directement en base). */
export const STAMP_TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 50;

interface Entry {
  stamp: string;
  at: number;
  value: unknown;
}

const entries = new Map<string, Entry>();

/** Empreinte de la table des factures : nombre de lignes et dernière modification. Une création, une modification ou une suppression la change. */
async function invoiceStamp(): Promise<string> {
  const row = await db.invoice.aggregate({ _count: { _all: true }, _max: { updatedAt: true } });
  return `${row._count._all}|${row._max.updatedAt?.toISOString() ?? ""}`;
}

/**
 * Réutilise un résultat calculé sur les factures tant qu'aucune facture n'a changé : la base n'envoie alors qu'une ligne au lieu de la liste entière.
 * Réservé aux compteurs et bandeaux du menu, recalculés à chaque page. `key` doit contenir tout ce qui fait varier le résultat (droits, date du jour).
 * Une erreur n'est jamais mise en mémoire.
 */
export async function reuseWhileInvoicesUnchanged<T>(key: string, compute: () => Promise<T>): Promise<T> {
  // Empreinte lue avant le calcul : une modification survenue entre-temps provoque un recalcul au prochain appel.
  const stamp = await invoiceStamp();
  const known = entries.get(key);
  if (known && known.stamp === stamp && Date.now() - known.at < STAMP_TTL_MS) return known.value as T;
  const value = await compute();
  if (!entries.has(key) && entries.size >= MAX_ENTRIES) entries.clear();
  entries.set(key, { stamp, at: Date.now(), value });
  return value;
}

/** Vide la mémoire (tests). */
export function clearInvoiceReuse(): void {
  entries.clear();
}
