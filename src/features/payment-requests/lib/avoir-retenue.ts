import { type Retenue, type RetenueLine, retenueTotal } from "@/features/payment-requests/lib/retenue";
import { round2 } from "@/utils/amounts";

/** Nombre maximal de dossiers imprimés sur l'avoir (au-delà : mention « et n autres »). */
export const AVOIR_RETENUE_MAX_LINES = 22;

/** Coordonnées fiscales d'un prestataire, reprises sur son avoir (saisies une fois, réutilisées pour ses prochains avoirs). */
export interface ProviderFiscal {
  adresse: string;
  tel: string;
  rc: string;
  nif: string;
  /** Article d'imposition (facultatif). */
  ai: string;
}

/** Libellés des coordonnées obligatoires avant d'imprimer l'avoir. */
export const FISCAL_REQUIRED: ReadonlyArray<{ key: "adresse" | "rc" | "nif"; label: string }> = [
  { key: "adresse", label: "adresse" },
  { key: "rc", label: "numéro de registre du commerce (RC)" },
  { key: "nif", label: "NIF" },
];

/** Coordonnées obligatoires encore vides (libellés). Liste vide : l'avoir peut être imprimé. */
export function missingFiscal(fiscal: Partial<ProviderFiscal> | null | undefined): string[] {
  return FISCAL_REQUIRED.filter((item) => !(fiscal?.[item.key] ?? "").trim()).map((item) => item.label);
}

/** Clé de recherche stable d'un prestataire (insensible à la casse, aux accents et à la ponctuation). */
export function providerFiscalKey(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

/** Tout ce qui s'imprime sur l'avoir et que l'on peut modifier. */
export interface AvoirContenu {
  num: string;
  /** Date de l'avoir, `AAAA-MM-JJ` (ou chaîne vide). */
  date: string;
  /** Lieu où l'avoir est fait (« Fait à … »), vide tant qu'il n'est pas renseigné. */
  lieu: string;
  prestataire: string;
  fiscal: ProviderFiscal;
  lignes: RetenueLine[];
}

/** Version précédente de l'avoir, gardée à chaque modification pour pouvoir la relire ou la réimprimer. */
export interface AvoirVersion {
  /** Date et heure de la modification, ISO. */
  le: string;
  par: string;
  /** Ce qui a changé (libellé lisible). */
  action: string;
  /** Contenu de l'avoir avant la modification. */
  avant: AvoirContenu;
}

/** Suivi d'un avoir sur retenue : créé automatiquement quand la retenue est enregistrée. */
export interface AvoirRetenueRecord {
  num: string;
  /** Date de création, `AAAA-MM-JJ`. */
  creeLe: string;
  creePar: string;
  /** a_envoyer : à envoyer au prestataire ; envoye : envoyé ; signe : exemplaire signé reçu. */
  statut: "a_envoyer" | "envoye" | "signe";
  /** Vrai quand la retenue a été retirée de la demande : l'avoir n'est plus à utiliser. */
  annule: boolean;
  /** Contenu modifié à la main ; null tant que l'avoir suit la retenue et les coordonnées du prestataire. */
  contenu: AvoirContenu | null;
  /** Versions précédentes, de la plus récente à la plus ancienne. */
  historique: AvoirVersion[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function readLignes(value: unknown): RetenueLine[] {
  if (!Array.isArray(value)) return [];
  const lignes: RetenueLine[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const montant = typeof item.montant === "number" ? item.montant : Number(item.montant);
    if (!Number.isFinite(montant)) continue;
    lignes.push({ dossier: text(item.dossier), facture: text(item.facture), date: text(item.date), montant: round2(montant) });
  }
  return lignes;
}

function readFiscal(value: unknown): ProviderFiscal {
  const item = isRecord(value) ? value : {};
  return { adresse: text(item.adresse), tel: text(item.tel), rc: text(item.rc), nif: text(item.nif), ai: text(item.ai) };
}

function readContenu(value: unknown): AvoirContenu | null {
  if (!isRecord(value) || !text(value.num)) return null;
  return { num: text(value.num), date: text(value.date), lieu: text(value.lieu), prestataire: text(value.prestataire), fiscal: readFiscal(value.fiscal), lignes: readLignes(value.lignes) };
}

/** Lit l'avoir enregistré dans le champ libre `extra` d'une demande (lecture tolérante). */
export function readAvoirRetenue(extra: unknown): AvoirRetenueRecord | null {
  const raw = isRecord(extra) ? extra.avoirRetenue : null;
  if (!isRecord(raw) || typeof raw.num !== "string" || !raw.num) return null;
  const statut = raw.statut === "envoye" || raw.statut === "signe" ? raw.statut : "a_envoyer";
  const historique: AvoirVersion[] = [];
  if (Array.isArray(raw.historique)) {
    for (const item of raw.historique) {
      const avant = isRecord(item) ? readContenu(item.avant) : null;
      if (isRecord(item) && avant) historique.push({ le: text(item.le), par: text(item.par), action: text(item.action), avant });
    }
  }
  return { num: raw.num, creeLe: text(raw.creeLe), creePar: text(raw.creePar), statut, annule: raw.annule === true, contenu: readContenu(raw.contenu), historique };
}

/** Lit les coordonnées d'un prestataire dans le registre (lecture tolérante). */
export function readProviderFiscal(registry: unknown, name: string): ProviderFiscal | null {
  const item = isRecord(registry) ? registry[providerFiscalKey(name)] : null;
  return isRecord(item) ? readFiscal(item) : null;
}

/** Contenu de l'avoir tel qu'il s'imprime : la version modifiée à la main, sinon celle qui suit la retenue et les coordonnées connues. */
export function effectiveContenu(record: AvoirRetenueRecord, request: { beneficiaire: string; adresse: string; retenue: Retenue | null }, fiscal: ProviderFiscal | null): AvoirContenu {
  if (record.contenu) return record.contenu;
  const known = fiscal ?? { adresse: "", tel: "", rc: "", nif: "", ai: "" };
  return { num: record.num, date: record.creeLe, lieu: "", prestataire: request.beneficiaire, fiscal: { ...known, adresse: known.adresse || request.adresse }, lignes: request.retenue?.lignes ?? [] };
}

/** Total des lignes d'un avoir (DA). */
export function contenuTotal(contenu: Pick<AvoirContenu, "lignes">): number {
  return retenueTotal(contenu.lignes);
}

/** Libellés de ce qui diffère entre deux contenus (pour le résumé de l'historique). Liste vide : rien n'a changé. */
export function contenuChanges(before: AvoirContenu, after: AvoirContenu): string[] {
  const changes: string[] = [];
  if (before.num !== after.num) changes.push("numéro");
  if (before.date !== after.date) changes.push("date");
  if (before.lieu.trim() !== after.lieu.trim()) changes.push("lieu");
  if (before.prestataire !== after.prestataire) changes.push("nom du prestataire");
  const keys: Array<[keyof ProviderFiscal, string]> = [["adresse", "adresse"], ["tel", "téléphone"], ["rc", "RC"], ["nif", "NIF"], ["ai", "article d'imposition"]];
  for (const [key, label] of keys) if (before.fiscal[key].trim() !== after.fiscal[key].trim()) changes.push(label);
  if (JSON.stringify(before.lignes) !== JSON.stringify(after.lignes)) changes.push("dossiers et montants");
  return changes;
}

/** Données de l'avoir prêtes à imprimer. */
export interface AvoirRetenueData {
  num: string;
  date: string | null;
  lieu: string;
  /** Référence de la demande de paiement concernée. */
  demande: string;
  prestataire: string;
  fiscal: ProviderFiscal;
  lignes: RetenueLine[];
  /** Lignes non imprimées faute de place. */
  masquees: number;
  /** Montant de l'avoir = total des lignes (DA). */
  total: number;
  /** Rappel brut / net de la demande : seulement tant que l'avoir égale la retenue de la demande, sinon null. */
  recap: { brut: number; net: number } | null;
}

/**
 * Prépare l'avoir à imprimer à partir de son contenu : le montant est la somme des lignes, sans autre calcul.
 * Le rappel brut / net de la demande n'est imprimé que si l'avoir est égal à la retenue de la demande.
 */
export function buildAvoirRetenue(contenu: AvoirContenu, demande: { ref: string; montant: number; retenue: Retenue | null }): AvoirRetenueData | null {
  if (contenu.lignes.length === 0) return null;
  const total = contenuTotal(contenu);
  const same = demande.retenue !== null && demande.retenue.total === total;
  return {
    num: contenu.num,
    date: contenu.date || null,
    lieu: contenu.lieu.trim(),
    demande: demande.ref,
    prestataire: contenu.prestataire,
    fiscal: contenu.fiscal,
    lignes: contenu.lignes.slice(0, AVOIR_RETENUE_MAX_LINES),
    masquees: Math.max(0, contenu.lignes.length - AVOIR_RETENUE_MAX_LINES),
    total,
    recap: same ? { brut: round2(demande.montant + total), net: demande.montant } : null,
  };
}

/**
 * Avoir à enregistrer sur la demande après une modification de la demande : créé dès qu'il y a une retenue (numéro AV-<réf. de la demande>),
 * conservé tel quel si la retenue ne change pas, marqué annulé si la retenue est retirée. Quand la retenue change alors que l'avoir avait été
 * modifié à la main, l'avoir repart de la nouvelle retenue et la version modifiée passe dans l'historique.
 * Renvoie null quand il n'y a ni retenue ni avoir à garder.
 */
export function nextAvoirRecord(existing: AvoirRetenueRecord | null, hasRetenue: boolean, retenueChanged: boolean, ref: string, actorName: string, today: string, nowIso: string): AvoirRetenueRecord | null {
  if (!hasRetenue) return existing ? { ...existing, annule: true } : null;
  if (!existing) return { num: `AV-${ref}`, creeLe: today, creePar: actorName, statut: "a_envoyer", annule: false, contenu: null, historique: [] };
  if (retenueChanged && existing.contenu) {
    const version: AvoirVersion = { le: nowIso, par: actorName, action: "Retenue modifiée : l'avoir repart de la nouvelle retenue", avant: existing.contenu };
    return { ...existing, annule: false, contenu: null, historique: [version, ...existing.historique] };
  }
  return { ...existing, annule: false };
}

/** Avoir d'une demande, contenu en vigueur et coordonnées manquantes, pour la fiche de la demande. */
export interface AvoirRetenueInfo {
  avoir: AvoirRetenueRecord;
  contenu: AvoirContenu;
  /** Coordonnées obligatoires encore vides : tant que la liste n'est pas vide, l'impression est bloquée. */
  manquant: string[];
}
