import type { Prisma } from "@/generated/prisma/client";

/** Noms des colonnes JSON qui stockent une liste de chaînes. */
export const STRING_LIST_FIELDS = ["paymentRefs", "invoiceRefs", "invoiceIds", "pieces", "noms", "types"] as const;

/** Champ JSON contenant une liste de chaînes. */
export type StringListField = (typeof STRING_LIST_FIELDS)[number];

/**
 * Lit une liste de chaînes stockée en JSON.
 * Toute valeur absente ou mal formée devient un tableau vide : les services gardent le type `string[]`.
 */
export function jsonList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/** Filtre Prisma : le tableau JSON contient cette valeur. */
export function jsonArrayHas(value: string): Prisma.JsonFilter {
  return { array_contains: value };
}

/** Filtre Prisma : le tableau JSON est vide. */
export function jsonArrayIsEmpty(): Prisma.JsonFilter {
  return { equals: [] };
}

/** Filtre Prisma : le tableau JSON contient au moins un élément. */
export function jsonArrayIsNotEmpty(): Prisma.JsonFilter {
  return { not: [] };
}

/**
 * Filtre Prisma : le tableau JSON contient au moins une des valeurs.
 * Remplace `hasSome`, indisponible sur un champ JSON.
 */
export function jsonArrayHasSome(values: readonly string[]): Prisma.BankStatementLineWhereInput {
  if (values.length === 0) return { id: { in: [] } };
  return { OR: values.map((value) => ({ invoiceRefs: { array_contains: value } })) };
}

/** Indique si le nom de champ est une liste de chaînes JSON. */
export function isStringListField(name: string): name is StringListField {
  return (STRING_LIST_FIELDS as readonly string[]).includes(name);
}
