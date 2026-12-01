import { CAAT_SUCCURSALES } from "@/features/invoices/caat-constants";

/** Nature de dépense choisie pour un remboursement client. */
export const REFUND_NATURE = "Remboursement";

/** Compagnie d'assurance à laquelle un remboursement est rattaché, avec ses succursales s'il y en a. */
export interface RefundCompany {
  nom: string;
  succursales: string[];
}

/** Rattachement des remboursements faits aux collègues d'Allo Assistance. */
export const EMPLOYEES_COMPANY = "EMPLOYÉS ALLO ASSISTANCE";

/** Compagnies proposées par défaut ; la liste est modifiable par l'administrateur. */
export const DEFAULT_REFUND_COMPANIES: readonly RefundCompany[] = [
  { nom: "CAAT", succursales: [...CAAT_SUCCURSALES] },
  { nom: "CAAR", succursales: ["Chéraga", "Bouzaréah", "Constantine", "Annaba", "Oran"] },
  { nom: "GAM", succursales: [] },
  { nom: "TRUST", succursales: [] },
  { nom: EMPLOYEES_COMPANY, succursales: [] },
];

/** Compagnie et succursale d'un remboursement. */
export interface RefundInfo {
  compagnie: string;
  succursale: string;
}

/** Texte de la nature de dépense imprimé sur la demande. */
export function refundNature(info: RefundInfo): string {
  if (info.compagnie === EMPLOYEES_COMPANY) return `${REFUND_NATURE} employé – ${EMPLOYEES_COMPANY}`;
  return `${REFUND_NATURE} client – ${info.compagnie}${info.succursale ? ` – ${info.succursale}` : ""}`;
}

/** Lit le rattachement d'un remboursement dans le JSON `extra` d'une demande ; null si ce n'est pas un remboursement. */
export function readRefund(extra: unknown): RefundInfo | null {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return null;
  const value = (extra as Record<string, unknown>).remboursement;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const compagnie = typeof record.compagnie === "string" ? record.compagnie.trim() : "";
  if (!compagnie) return null;
  return { compagnie, succursale: typeof record.succursale === "string" ? record.succursale.trim() : "" };
}

/** Nom de compagnie normalisé (majuscules, espaces simples). */
export function normalizeCompany(name: string): string {
  return name.replace(/\s+/g, " ").trim().toUpperCase();
}

/** Remboursement lu dans une demande de paiement. */
export interface RefundRow extends RefundInfo {
  id: string;
  ref: string;
  date: string | null;
  beneficiaire: string;
  montant: number;
  nature: string;
  statut: string;
}

/** Total d'un groupe de remboursements. */
export interface RefundTotal {
  label: string;
  count: number;
  total: number;
}

/** Totaux par compagnie, puis par succursale pour chaque compagnie qui en a. */
export function summarizeRefunds(rows: readonly RefundRow[]): { byCompany: RefundTotal[]; bySuccursale: Array<{ compagnie: string; rows: RefundTotal[] }> } {
  const add = (map: Map<string, RefundTotal>, label: string, montant: number): void => {
    const current = map.get(label) ?? { label, count: 0, total: 0 };
    current.count += 1;
    current.total = Math.round((current.total + montant) * 100) / 100;
    map.set(label, current);
  };
  const companies = new Map<string, RefundTotal>();
  const branches = new Map<string, Map<string, RefundTotal>>();
  for (const row of rows) {
    add(companies, row.compagnie, row.montant);
    if (row.succursale) {
      const inner = branches.get(row.compagnie) ?? new Map<string, RefundTotal>();
      add(inner, row.succursale, row.montant);
      branches.set(row.compagnie, inner);
    }
  }
  const sorted = (map: Map<string, RefundTotal>): RefundTotal[] => [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "fr"));
  return { byCompany: sorted(companies), bySuccursale: [...branches.entries()].sort(([a], [b]) => a.localeCompare(b, "fr")).map(([compagnie, inner]) => ({ compagnie, rows: sorted(inner) })) };
}

/** Le texte parle d'un remboursement (« remboursement », « Remb. client »…) ? */
export function mentionsRefund(text: string): boolean {
  return /rembours/i.test(text);
}

/**
 * État d'un remboursement : « incomplet » tant que la compagnie n'est pas choisie (cas d'un import ou d'un texte libre qui parle de remboursement),
 * « complet » une fois la compagnie enregistrée, null si la demande n'est pas un remboursement.
 */
export function refundStatus(extra: unknown, nature: string): "complet" | "incomplet" | null {
  if (readRefund(extra)) return "complet";
  const pending = Boolean(extra && typeof extra === "object" && !Array.isArray(extra) && (extra as Record<string, unknown>).remboursement);
  return pending || mentionsRefund(nature) ? "incomplet" : null;
}

/**
 * Date d'établissement d'une demande : la date enregistrée ; à défaut (anciennes demandes venues du classeur Excel,
 * qui n'avaient pas de date) la date de la première facture indiquée sur la demande, pour ne pas perdre le passif.
 */
export function requestDate(date: string | null, extra: unknown): string | null {
  if (date) return date;
  const factures = extra && typeof extra === "object" && !Array.isArray(extra) ? (extra as Record<string, unknown>).factures : null;
  if (!Array.isArray(factures)) return null;
  for (const item of factures) {
    const value = item && typeof item === "object" ? (item as { d?: unknown }).d : null;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  }
  return null;
}
