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

/** Succursale des compagnies qui n'en ont pas (GAM, TRUST…) : leur siège. */
export const DIRECTION_GENERALE = "Direction générale";

/** Compagnie, succursale et agence d'un remboursement. */
export interface RefundInfo {
  compagnie: string;
  succursale: string;
  /** Agence du client remboursé (obligatoire sauf pour les remboursements aux employés ; absente des anciennes demandes). */
  agence?: string;
}

/** Texte de la nature de dépense imprimé sur la demande. */
export function refundNature(info: RefundInfo): string {
  if (info.compagnie === EMPLOYEES_COMPANY) return `${REFUND_NATURE} employé – ${EMPLOYEES_COMPANY}`;
  return `${REFUND_NATURE} client – ${info.compagnie}${info.succursale ? ` – ${info.succursale}` : ""}${info.agence ? ` – agence ${info.agence}` : ""}`;
}

/** Lit le rattachement d'un remboursement dans le JSON `extra` d'une demande ; null si ce n'est pas un remboursement. */
export function readRefund(extra: unknown): RefundInfo | null {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return null;
  const value = (extra as Record<string, unknown>).remboursement;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const compagnie = typeof record.compagnie === "string" ? record.compagnie.trim() : "";
  if (!compagnie) return null;
  const agence = typeof record.agence === "string" ? record.agence.trim() : "";
  return { compagnie, succursale: typeof record.succursale === "string" ? record.succursale.trim() : "", ...(agence ? { agence } : {}) };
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

const plainKey = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

/** Clé d'une succursale : « Alger 1 », « ALGER I » et « Alger I » donnent la même clé. */
function branchKey(text: string): string {
  const key = plainKey(text);
  return key.startsWith("ALGER") ? key.replace(/III$/, "3").replace(/II$/, "2").replace(/I$/, "1") : key;
}

/** Compagnie et succursale lues dans un fichier (colonnes du canevas), ou la raison du refus. */
export type RefundResolution = { ok: true; info: RefundInfo } | { ok: false; error: string };

/**
 * Rattache un remboursement à une compagnie, une succursale et une agence, d'après le texte saisi dans le canevas.
 * La compagnie est reconnue même écrite autrement (« GAM ASSURANCE », « caat »). CAAT et CAAR : succursale à choisir.
 * Les compagnies sans succursale (GAM, TRUST…) sont rattachées à la « Direction générale ». L'agence est obligatoire pour CAAT et CAAR,
 * facultative pour GAM et TRUST, sans objet pour les employés.
 */
export function resolveRefund(companyText: string, branchText: string, companies: readonly RefundCompany[], agenceText = ""): RefundResolution {
  const typed = plainKey(companyText);
  if (!typed) return { ok: false, error: `compagnie manquante (${companies.map((company) => company.nom).join(", ")})` };
  const byLength = [...companies].sort((a, b) => plainKey(b.nom).length - plainKey(a.nom).length);
  const company = byLength.find((entry) => plainKey(entry.nom) === typed) ?? byLength.find((entry) => typed.includes(plainKey(entry.nom))) ?? (typed.startsWith("EMPLOY") ? companies.find((entry) => entry.nom === EMPLOYEES_COMPANY) : undefined);
  if (!company) return { ok: false, error: `compagnie « ${companyText.trim()} » inconnue (${companies.map((entry) => entry.nom).join(", ")})` };
  if (company.nom === EMPLOYEES_COMPANY) return { ok: true, info: { compagnie: company.nom, succursale: "" } };
  const agence = agenceText.replace(/\s+/g, " ").trim();
  // Compagnie sans succursale (GAM, TRUST…) : rattachée à la Direction générale, agence facultative.
  if (company.succursales.length === 0) return { ok: true, info: { compagnie: company.nom, succursale: DIRECTION_GENERALE, ...(agence ? { agence } : {}) } };
  if (!agence) return { ok: false, error: `agence manquante pour ${company.nom}` };
  const wanted = branchKey(branchText);
  if (!wanted) return { ok: false, error: `succursale manquante pour ${company.nom} (${company.succursales.join(", ")})` };
  const branch = company.succursales.find((name) => branchKey(name) === wanted);
  if (!branch) return { ok: false, error: `succursale « ${branchText.trim()} » inconnue pour ${company.nom} (${company.succursales.join(", ")})` };
  return { ok: true, info: { compagnie: company.nom, succursale: branch, agence } };
}
