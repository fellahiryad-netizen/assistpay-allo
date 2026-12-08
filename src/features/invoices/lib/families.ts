import type { Prisma } from "@/generated/prisma/client";

/** Familles de factures fournisseurs (onglets de la liste) : le regroupement tolère accents, majuscules et fautes de frappe des catégories. */
export const SUPPLIER_FAMILIES = ["assistance", "bdg", "remboursements", "autres"] as const;

/** Famille de factures fournisseurs. */
export type SupplierFamily = (typeof SUPPLIER_FAMILIES)[number];

/** Libellés des onglets. */
export const FAMILY_LABELS: Readonly<Record<SupplierFamily, string>> = {
  assistance: "Prestataires assistance",
  bdg: "Prestataires BDG",
  remboursements: "Remboursements clients",
  autres: "Fournisseurs et charges",
};

const ASSISTANCE: Prisma.InvoiceWhereInput = { categorie: { contains: "assistance", mode: "insensitive" } };
const BDG: Prisma.InvoiceWhereInput = { categorie: { contains: "bdg", mode: "insensitive" } };
const REMBOURSEMENTS: Prisma.InvoiceWhereInput = { OR: [{ categorie: { contains: "rembours", mode: "insensitive" } }, { categorie: { contains: "restitution", mode: "insensitive" } }] };

/** Condition de la base pour une famille ; « autres » est tout ce qui n'est dans aucune des trois premières. */
export function familyWhere(family: SupplierFamily): Prisma.InvoiceWhereInput {
  if (family === "assistance") return { AND: [ASSISTANCE, { NOT: BDG }, { NOT: REMBOURSEMENTS }] };
  if (family === "bdg") return { AND: [BDG, { NOT: REMBOURSEMENTS }] };
  if (family === "remboursements") return REMBOURSEMENTS;
  return { AND: [{ NOT: ASSISTANCE }, { NOT: BDG }, { NOT: REMBOURSEMENTS }] };
}
