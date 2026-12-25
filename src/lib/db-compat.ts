import { isStringListField, jsonList } from "@/lib/json-list";

/** Filtre Prisma d'une liste de chaînes, avant conversion JSON. */
interface LegacyListFilter {
  has?: unknown;
  hasSome?: unknown;
  isEmpty?: unknown;
}

/**
 * Indique si la valeur est un objet simple.
 * Les `Decimal` Prisma, dates et buffers restent intacts : les recopier ferait perdre `toNumber()`.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Chemin JSON MySQL (`$.cle.sousCle`) à partir du tableau PostgreSQL `["cle", "sousCle"]`. */
function mysqlJsonPath(path: readonly string[]): string {
  return `$.${path.join(".")}`;
}

/** Indique si l'objet ressemble à un ancien filtre `has` / `isEmpty` de liste PostgreSQL. */
function isLegacyListFilter(value: unknown): value is LegacyListFilter {
  return isPlainObject(value) && ("has" in value || "hasSome" in value || "isEmpty" in value);
}

/**
 * Convertit `{ has }` / `{ isEmpty }` en filtres JSON (`array_contains`, `equals`, `not`).
 * Les services gardent l'écriture Prisma des listes PostgreSQL.
 */
function rewriteListFilter(filter: LegacyListFilter): Record<string, unknown> {
  if (filter.has !== undefined) return { array_contains: filter.has };
  if (filter.isEmpty === true) return { equals: [] };
  if (filter.isEmpty === false) return { not: [] };
  return { ...filter };
}

/**
 * Parcourt les arguments Prisma : sous MySQL, retire `mode: "insensitive"` et convertit les chemins JSON ;
 * réécrit aussi les filtres de listes JSON (`has` / `isEmpty`) pour les deux moteurs.
 */
export function rewriteQueryArgs(value: unknown, mysql: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => rewriteQueryArgs(item, mysql));
  if (!isPlainObject(value)) return value;

  const rewritten: Record<string, unknown> = {};
  const extraNot: unknown[] = [];

  for (const [key, child] of Object.entries(value)) {
    if (mysql && key === "mode" && child === "insensitive") continue;
    if (mysql && key === "path" && Array.isArray(child) && child.every((item) => typeof item === "string")) {
      rewritten[key] = mysqlJsonPath(child);
      continue;
    }

    if (isStringListField(key) && isLegacyListFilter(child)) {
      if (Array.isArray(child.hasSome)) {
        rewritten.OR = child.hasSome.map((item) => ({ [key]: { array_contains: item } }));
        continue;
      }
      if (child.isEmpty === false && child.has === undefined) {
        extraNot.push({ [key]: { equals: [] } });
        continue;
      }
      rewritten[key] = rewriteListFilter(child);
      continue;
    }

    rewritten[key] = rewriteQueryArgs(child, mysql);
  }

  if (extraNot.length === 0) return rewritten;

  const existingNot = rewritten.NOT;
  const notList = existingNot === undefined ? extraNot : Array.isArray(existingNot) ? [...existingNot, ...extraNot] : [existingNot, ...extraNot];
  return { ...rewritten, NOT: notList.length === 1 ? notList[0] : notList };
}

/**
 * Convertit les listes JSON lues en `string[]`, y compris dans les objets imbriqués.
 * Les autres tableaux (résultats de `findMany`, etc.) sont parcourus sans être transformés.
 */
export function normalizeStringLists(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => normalizeStringLists(item));
  if (!isPlainObject(value)) return value;

  const normalized: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isStringListField(key) && (Array.isArray(child) || child === null)) {
      normalized[key] = jsonList(child);
      continue;
    }
    normalized[key] = normalizeStringLists(child);
  }
  return normalized;
}
