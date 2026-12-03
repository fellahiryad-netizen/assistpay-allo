/** Facture fournisseur telle que la recherche de doublons la lit. */
export interface DuplicateCandidate {
  id: string;
  numero: string;
  tiers: string;
  libelle: string;
  montant: number;
  status: "EN_ATTENTE" | "REGLE" | "ANNULE";
  /** Date de la facture (AAAA-MM-JJ), vide si inconnue. */
  dateFacture: string;
  dateOperation: string;
  origine: string;
  /** Date de saisie dans le CRM (AAAA-MM-JJ). */
  creeLe: string;
  /** Vrai quand la facture est déjà liée à une demande de paiement ou à un règlement. */
  liee?: boolean;
}

/** Raison pour laquelle plusieurs factures sont rapprochées. */
export type DuplicateKind = "numero" | "montant";

/** Groupe de factures qui ressemblent à un doublon. */
export interface DuplicateGroup {
  key: string;
  kind: DuplicateKind;
  tiers: string;
  /** Explication courte affichée au-dessus du groupe. */
  reason: string;
  items: DuplicateCandidate[];
  /** Identifiant de la facture qui semble la bonne (la seule réglée), sinon vide. */
  keepId: string;
  /** Vrai quand une facture au moins reste à régler : c'est ce qui déclenche la pastille et le bandeau. */
  urgent: boolean;
  /** Toutes réglées avec des montants différents : plutôt un complément qu'un doublon. */
  complement: boolean;
}

const strip = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** Numéro sans espaces ni points, et sans suffixe de complément (« comp », « bis », « suite ») : « BDG00308/2026 comp » = « BDG00308/2026 ». */
const numeroKey = (s: string): string => strip(s).replace(/\s+(comp|complement|bis|suite)\.?$/, "").replace(/[\s.]/g, "");

/**
 * Cherche les doublons parmi les factures fournisseurs non annulées :
 * (1) même prestataire et même numéro (un suffixe « comp » ou « bis » est ignoré) ; (2) même prestataire, même montant, même date de facture et même numéro (ou aucun numéro des deux côtés).
 * Une facture ne figure que dans un seul groupe (le groupe « même numéro » passe avant).
 */
export function findDuplicates(candidates: readonly DuplicateCandidate[], ignored: ReadonlySet<string> = new Set()): DuplicateGroup[] {
  const live = candidates.filter((c) => c.status !== "ANNULE" && strip(c.tiers) !== "");
  const used = new Set<string>();
  const groups: DuplicateGroup[] = [];

  const collect = (kind: DuplicateKind, keyOf: (c: DuplicateCandidate) => string, reason: (items: DuplicateCandidate[]) => string): void => {
    const by = new Map<string, DuplicateCandidate[]>();
    for (const c of live) {
      if (used.has(c.id)) continue;
      const key = keyOf(c);
      if (!key) continue;
      by.set(key, [...(by.get(key) ?? []), c]);
    }
    for (const [key, items] of by) {
      if (items.length < 2) continue;
      if (ignored.has(`${kind}:${key}`)) continue;
      for (const i of items) used.add(i.id);
      const paid = items.filter((i) => i.status === "REGLE");
      groups.push({
        key: `${kind}:${key}`,
        kind,
        tiers: items[0]?.tiers ?? "",
        reason: reason(items),
        items: [...items].sort((a, b) => (b.dateFacture || b.creeLe).localeCompare(a.dateFacture || a.creeLe)),
        keepId: paid.length === 1 ? (paid[0]?.id ?? "") : "",
        urgent: items.some((i) => i.status !== "REGLE"),
        complement: paid.length === items.length && new Set(items.map((i) => i.montant.toFixed(2))).size > 1,
      });
    }
  };

  collect("numero", (c) => (numeroKey(c.numero) ? `${strip(c.tiers)}|${numeroKey(c.numero)}` : ""), (items) => `Même numéro « ${items[0]?.numero ?? ""} » pour le même prestataire`);
  collect("montant", (c) => (c.montant > 0 && c.dateFacture ? `${strip(c.tiers)}|${c.montant.toFixed(2)}|${c.dateFacture}|${numeroKey(c.numero)}` : ""), (items) => `Même montant et même date de facture (${items[0]?.dateFacture.split("-").reverse().join("/") ?? ""})`);

  return groups.sort((a, b) => a.tiers.localeCompare(b.tiers, "fr") || a.key.localeCompare(b.key));
}
