import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { operatorOf, type TelecomInput } from "@/features/telecom/lib/telecom";
import { mergeActivityIntoExtra, type Activity } from "@/features/invoices/lib/activity";

const loose = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);

/** Paiement partiel enregistré sur une facture. */
export interface PartialPayment {
  date: string;
  montant: number;
  type: string;
  numero: string;
}

const paymentSchema = z.object({
  date: z.coerce.string().default(""),
  montant: z.coerce.number().finite(),
  type: z.coerce.string().default(""),
  numero: z.coerce.string().default(""),
});

/**
 * Champs complémentaires d'une facture, conservés en JSON (`Invoice.extra`) :
 * paiements partiels, règlement séparé des débours et des frais (BDG), groupe de règlement, envoi de virements…
 */
export const invoiceExtraSchema = z
  .object({
    paiements: loose(z.array(paymentSchema)),
    regDebours: loose(z.union([z.string(), z.boolean()])),
    regFrais: loose(z.union([z.string(), z.boolean()])),
    factureDebours: loose(z.string()),
    factureFrais: loose(z.string()),
    groupe: loose(z.object({ id: z.coerce.string(), montant: z.coerce.number() }).passthrough()),
    inclusDans: loose(z.union([z.string(), z.array(z.string())])),
    detail: loose(z.array(z.string())),
    /** Part couverte par le virement global pour chaque ligne de `detail` quand la facture est payée en plusieurs envois. */
    /** Envoi(s) de virements qui ont payé la facture (« sept-01-2026 + sept2026 »). */
    virement: loose(z.object({ lots: z.string().optional().catch(undefined) }).passthrough()),
    detailParts: loose(z.record(z.string(), z.number())),
    global: loose(z.boolean()),
    envoi: loose(z.string()),
    refPaiement: loose(z.string()),
    dblOk: loose(z.boolean()),
    dblOkWith: loose(z.array(z.string())),
    /** Retenue (trop-versé à déduire) de la demande de paiement de cette facture : le net payé la solde avec cette retenue. */
    retenueDp: loose(z.number().finite()),
    /** Activité d'une facture fournisseur : assistance, bdg ou autre (voir `activityOf`). */
    activite: loose(z.string()),
    /** Geste commercial : la créance est abandonnée (facture annulée) avec son motif, l'auteur et la date. */
    geste: loose(z.object({ motif: z.string(), par: z.string().optional().catch(undefined), le: z.string().optional().catch(undefined) }).passthrough()),
  })
  .passthrough();

/** Champs complémentaires lus. */
export type InvoiceExtra = z.infer<typeof invoiceExtraSchema>;

/** Lit le JSON `extra` sans jamais échouer (valeurs invalides ignorées). */
export function readExtra(extra: Prisma.JsonValue): InvoiceExtra {
  const parsed = invoiceExtraSchema.safeParse(extra && typeof extra === "object" && !Array.isArray(extra) ? extra : {});
  return parsed.success ? parsed.data : {};
}

/** Prépare un objet `extra` pour l'écriture en base. */
export function writeExtra(extra: InvoiceExtra): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(extra)) as Prisma.InputJsonObject;
}

/** Nom de la dernière personne ayant saisi ou modifié la facture (champs `maj` puis `cree` de l'ancienne version). */
export function authorOf(extra: Record<string, unknown>): string {
  for (const key of ["maj", "cree"]) {
    const value = extra[key];
    if (value && typeof value === "object" && typeof (value as { nom?: unknown }).nom === "string") return (value as { nom: string }).nom;
  }
  return "";
}

/** `extra` à écrire pour fixer l'activité : fusionne avec l'extra existant (aucune autre clé n'est perdue). */
export function extraWithActivity(current: Prisma.JsonValue, activity: Activity): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(mergeActivityIntoExtra(current, activity))) as Prisma.InputJsonObject;
}

/**
 * `extra` avec les mois payés et le type de ligne d'un opérateur télécom (clés `moisTelecom` et `ligneTelecom`), fusionnés avec l'existant :
 * aucune autre clé n'est perdue. Sans saisie (`telecom` vide), l'extra reste tel quel.
 */
export function extraWithTelecom(current: unknown, tiers: string, telecom: TelecomInput | null | undefined): Prisma.InputJsonObject {
  const base = current && typeof current === "object" && !Array.isArray(current) ? (JSON.parse(JSON.stringify(current)) as Record<string, unknown>) : {};
  const operator = operatorOf(tiers);
  if (!operator || !telecom || !telecom.periode) return base as Prisma.InputJsonObject;
  base.moisTelecom = { periode: telecom.periode, periodeFin: telecom.periodeFin > telecom.periode ? telecom.periodeFin : "" };
  if (operator === "Algérie Télécom") base.ligneTelecom = telecom.ligne;
  else delete base.ligneTelecom;
  return base as Prisma.InputJsonObject;
}

/** Mois payés et type de ligne notés sur une facture (`null` s'ils n'ont pas été saisis). */
export function readTelecom(extra: unknown): TelecomInput | null {
  const raw = extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>) : {};
  const mois = raw.moisTelecom && typeof raw.moisTelecom === "object" ? (raw.moisTelecom as Record<string, unknown>) : null;
  if (!mois || typeof mois.periode !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mois.periode)) return null;
  const fin = typeof mois.periodeFin === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(mois.periodeFin) ? mois.periodeFin : "";
  return { periode: mois.periode, periodeFin: fin, ligne: typeof raw.ligneTelecom === "string" ? raw.ligneTelecom : "" };
}
