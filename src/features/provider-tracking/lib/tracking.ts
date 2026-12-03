/* Suivi des paiements des prestataires (assistance routière et BDG) : fonctions pures de lecture.
   Aucun calcul de facture n'est refait ici : les restes à payer et les paiements viennent des factures telles qu'elles sont déjà enregistrées. */

/** Activités suivies. */
export type TrackActivity = "assistance" | "bdg";

/** Libellés des activités. */
export const TRACK_LABELS: Readonly<Record<TrackActivity, string>> = { assistance: "Assistance routière", bdg: "Bris de glace" };

/** Paiement reçu par le prestataire (un règlement total, partiel ou une partie débours / frais). */
export interface TrackPayment {
  /** Date du paiement (AAAA-MM-JJ), vide si inconnue. */
  date: string;
  /** Mois du paiement (AAAA-MM) quand la date exacte manque : déduit du lot de virement. Vide si inconnu. */
  month?: string;
  /** Vrai quand le mois est une déduction (lot de virement) et non une date saisie. */
  approx?: boolean;
  montant: number;
  /** Mode ou type de paiement (virement, chèque…). */
  mode: string;
  /** Référence : numéro du virement, du chèque ou du paiement. */
  ref: string;
}

/** Facture fournisseur telle que le suivi la lit. */
export interface TrackInvoice {
  id: string;
  tiers: string;
  activity: TrackActivity;
  numero: string;
  libelle: string;
  /** Date de la facture (AAAA-MM-JJ). */
  date: string;
  montant: number;
  /** Reste à payer (0 si réglée). */
  reste: number;
  reglee: boolean;
  payments: TrackPayment[];
}

/** Virement retrouvé sur le relevé bancaire, rattaché à un prestataire par son nom. */
export interface TrackBank {
  id: string;
  /** Date du virement (AAAA-MM-JJ). */
  date: string;
  montant: number;
  libelle: string;
  /** Vrai quand le virement a été rattaché au prestataire par son montant (nom absent ou mal écrit). */
  byAmount?: boolean;
}

/** Virement d'un fichier de virements (lot assistance A ou BDG B) vers un bénéficiaire. */
export interface TrackTransfer {
  id: string;
  /** Mois du lot (AAAA-MM). */
  month: string;
  montant: number;
  /** Référence du lot (« Aout03 », « juillet bdg »…). */
  ref: string;
  activity: TrackActivity | "autre";
  /** Compte du bénéficiaire (identifie la personne même si le nom est écrit autrement). */
  compte: string;
  /** Ville du bénéficiaire telle qu'écrite dans le fichier. */
  ville: string;
  nom: string;
}

/** Filtres du tableau de bord. */
export interface TrackFilter {
  activity: TrackActivity | "";
  /** Année des paiements (et des factures en attente) ; 0 = toutes. */
  year: number;
  q: string;
}

/** Une ligne d'historique : un paiement rattaché à sa facture. */
export interface TrackEvent extends TrackPayment {
  invoiceId: string;
  numero: string;
  libelle: string;
  tiers: string;
  activity: TrackActivity;
  /** Montant de la facture. */
  facture: number;
}

/** Synthèse d'un prestataire. */
export interface ProviderTrack {
  tiers: string;
  activities: TrackActivity[];
  /** Total débloqué (payé) sur la période choisie. */
  paid: number;
  paidCount: number;
  /** Reste à payer sur les factures en attente. */
  due: number;
  dueCount: number;
  /** Facture la plus ancienne en attente (jours depuis sa date). */
  oldestDays: number;
  lastPayment: TrackEvent | null;
  /** Dernière facture en attente (la plus récente). */
  lastPending: TrackInvoice | null;
  /** Total facturé (factures de la période). */
  invoiced: number;
}

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const yearOf = (iso: string): number => Number(iso.slice(0, 4)) || 0;

/** Mois (AAAA-MM) d'un paiement : celui de sa date, sinon le mois déduit du lot, sinon vide. */
export const monthOfPayment = (p: Pick<TrackPayment, "date" | "month">): string => (p.date ? p.date.slice(0, 7) : (p.month ?? ""));
const norm = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nombre de jours entre deux dates ISO (0 si l'une manque). */
export function daysSince(iso: string, today: string): number {
  if (!iso || !today) return 0;
  const a = Date.parse(`${iso}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 86_400_000)) : 0;
}

/** Tous les paiements des factures, du plus récent au plus ancien (date inconnue en dernier). */
export function paymentEvents(invoices: readonly TrackInvoice[], filter: Pick<TrackFilter, "activity" | "year"> = { activity: "", year: 0 }): TrackEvent[] {
  const out: TrackEvent[] = [];
  for (const inv of invoices) {
    if (filter.activity && inv.activity !== filter.activity) continue;
    for (const p of inv.payments) {
      if (filter.year && yearOf(monthOfPayment(p)) !== filter.year) continue;
      out.push({ ...p, invoiceId: inv.id, numero: inv.numero, libelle: inv.libelle, tiers: inv.tiers, activity: inv.activity, facture: inv.montant });
    }
  }
  return out.sort((a, b) => (b.date || monthOfPayment(b)).localeCompare(a.date || monthOfPayment(a)) || b.montant - a.montant);
}

/** Synthèse par prestataire, les plus gros restes à payer en premier. */
export function providerTracks(invoices: readonly TrackInvoice[], filter: TrackFilter, today: string): ProviderTrack[] {
  const needle = norm(filter.q.trim());
  const by = new Map<string, TrackInvoice[]>();
  for (const inv of invoices) {
    if (filter.activity && inv.activity !== filter.activity) continue;
    if (needle && !norm(inv.tiers).includes(needle)) continue;
    by.set(inv.tiers, [...(by.get(inv.tiers) ?? []), inv]);
  }
  const out: ProviderTrack[] = [];
  for (const [tiers, list] of by) {
    const events = paymentEvents(list, filter);
    const pending = list.filter((i) => !i.reglee && i.reste > 0 && (!filter.year || yearOf(i.date) === filter.year || yearOf(i.date) === 0));
    const byRecent = [...pending].sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.numero.localeCompare(a.numero));
    const oldest = pending.reduce((n, i) => Math.max(n, daysSince(i.date, today)), 0);
    const inYear = filter.year ? list.filter((i) => yearOf(i.date) === filter.year) : list;
    if (!events.length && !pending.length && !inYear.length) continue;
    out.push({
      tiers,
      activities: [...new Set(list.map((i) => i.activity))],
      paid: r2(events.reduce((s, e) => s + e.montant, 0)),
      paidCount: new Set(events.map((e) => e.invoiceId)).size,
      due: r2(pending.reduce((s, i) => s + i.reste, 0)),
      dueCount: pending.length,
      oldestDays: oldest,
      lastPayment: events[0] ?? null,
      lastPending: byRecent[0] ?? null,
      invoiced: r2(inYear.reduce((s, i) => s + i.montant, 0)),
    });
  }
  return out.sort((a, b) => b.due - a.due || b.paid - a.paid || a.tiers.localeCompare(b.tiers, "fr"));
}

/** Totaux généraux du tableau de bord. */
export function trackTotals(tracks: readonly ProviderTrack[]): { paid: number; due: number; dueCount: number; paidCount: number; providers: number; withDue: number } {
  return {
    paid: r2(tracks.reduce((s, t) => s + t.paid, 0)),
    due: r2(tracks.reduce((s, t) => s + t.due, 0)),
    dueCount: tracks.reduce((s, t) => s + t.dueCount, 0),
    paidCount: tracks.reduce((s, t) => s + t.paidCount, 0),
    providers: tracks.length,
    withDue: tracks.filter((t) => t.due > 0).length,
  };
}

/** Paiements par mois (AAAA-MM) sur les 12 derniers mois comptés jusqu'au mois de `today`, ou sur l'année choisie. */
export function monthlyPayments(events: readonly TrackEvent[], year: number, today: string): Array<{ key: string; label: string; amount: number; count: number }> {
  const keys: string[] = [];
  if (year) for (let m = 1; m <= 12; m++) keys.push(`${year}-${String(m).padStart(2, "0")}`);
  else {
    const [y = 0, m = 1] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    }
  }
  const short = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  return keys.map((key) => {
    const hit = events.filter((e) => monthOfPayment(e) === key);
    return { key, label: `${short[Number(key.slice(5)) - 1] ?? ""} ${key.slice(2, 4)}`, amount: r2(hit.reduce((s, e) => s + e.montant, 0)), count: hit.length };
  });
}

const fmtDA = (n: number): string => `${r2(n).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DA`;
const fmtDate = (iso: string): string => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "date inconnue");

/** Texte à dire ou à envoyer au prestataire : ce qui est débloqué, la dernière facture payée et ce qui reste en attente. */
export function providerSummaryText(t: ProviderTrack, yearLabel: string): string {
  const lines = [`${t.tiers} – situation ${yearLabel}`];
  if (t.paidCount) {
    lines.push(`Débloqué : ${fmtDA(t.paid)} sur ${t.paidCount} facture(s).`);
    if (t.lastPayment) lines.push(`Dernier paiement : ${fmtDA(t.lastPayment.montant)}, facture ${t.lastPayment.numero || "sans numéro"}, le ${fmtDate(t.lastPayment.date)}${t.lastPayment.ref ? ` (réf. ${t.lastPayment.ref})` : ""}.`);
  } else lines.push("Aucun paiement débloqué sur cette période.");
  if (t.dueCount) {
    lines.push(`En attente : ${fmtDA(t.due)} sur ${t.dueCount} facture(s), la plus ancienne depuis ${t.oldestDays} jour(s).`);
    if (t.lastPending) lines.push(`Dernière facture en attente : ${t.lastPending.numero || "sans numéro"} du ${fmtDate(t.lastPending.date)}, ${fmtDA(t.lastPending.reste)}.`);
  } else lines.push("Rien en attente : toutes ses factures sont réglées.");
  return lines.join("\n");
}

/** Ligne du résumé mensuel d'un prestataire : ce qui est payé ce mois-là et ce qui reste en attente pour les factures de ce mois. */
export interface MonthRow {
  /** AAAA-MM, ou « inconnu ». */
  key: string;
  label: string;
  /** Paiements débloqués dans le mois. */
  count: number;
  amount: number;
  /** Nombre de paiements dont le mois est déduit du lot de virement. */
  approx: number;
  /** Dernier paiement du mois. */
  last: TrackEvent | null;
  /** Reste à payer sur les factures datées de ce mois, et leur nombre. */
  due: number;
  dueCount: number;
  /** Virements du relevé bancaire dans le mois, et leur nombre. */
  bank: number;
  bankCount: number;
  /** Virements des fichiers de virements dans le mois, et leur nombre. */
  transfer: number;
  transferCount: number;
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const monthLabel = (key: string): string => {
  if (key === "inconnu") return "Mois non précisé";
  const l = `${MOIS[Number(key.slice(5)) - 1] ?? key} ${key.slice(0, 4)}`;
  return l.charAt(0).toUpperCase() + l.slice(1);
};

/** Tableau par mois (ordre chronologique, mois inconnu à la fin) : payé, dernier paiement, en attente ; avec les totaux globaux. */
export function monthlySummary(events: readonly TrackEvent[], pending: readonly TrackInvoice[] = [], bank: readonly TrackBank[] = [], transfers: readonly TrackTransfer[] = []): { rows: MonthRow[]; total: { count: number; amount: number; invoices: number; due: number; dueCount: number; bank: number; bankCount: number; transfer: number; transferCount: number } } {
  const by = new Map<string, MonthRow>();
  const at = (key: string): MonthRow => {
    const row = by.get(key) ?? { key, label: monthLabel(key), count: 0, amount: 0, approx: 0, last: null, due: 0, dueCount: 0, bank: 0, bankCount: 0, transfer: 0, transferCount: 0 };
    by.set(key, row);
    return row;
  };
  for (const e of events) {
    const row = at(monthOfPayment(e) || "inconnu");
    row.count += 1;
    row.amount = r2(row.amount + e.montant);
    if (e.approx) row.approx += 1;
    if (!row.last || (e.date || "") > (row.last.date || "")) row.last = e;
  }
  for (const inv of pending) {
    const row = at(inv.date ? inv.date.slice(0, 7) : "inconnu");
    row.due = r2(row.due + inv.reste);
    row.dueCount += 1;
  }
  for (const t of bank) {
    const row = at(t.date ? t.date.slice(0, 7) : "inconnu");
    row.bank = r2(row.bank + t.montant);
    row.bankCount += 1;
  }
  for (const t of transfers) {
    const row = at(t.month || "inconnu");
    row.transfer = r2(row.transfer + t.montant);
    row.transferCount += 1;
  }
  const rows = [...by.values()].sort((a, b) => (a.key === "inconnu" ? 1 : b.key === "inconnu" ? -1 : a.key.localeCompare(b.key)));
  return {
    rows,
    total: { count: events.length, amount: r2(events.reduce((s, e) => s + e.montant, 0)), invoices: new Set(events.map((e) => e.invoiceId)).size, due: r2(pending.reduce((s, i) => s + i.reste, 0)), dueCount: pending.length, bank: r2(bank.reduce((s, t) => s + t.montant, 0)), bankCount: bank.length, transfer: r2(transfers.reduce((s, t) => s + t.montant, 0)), transferCount: transfers.length },
  };
}

const NOISE = new Set(["sarl", "eurl", "spa", "ets", "societe", "ste", "sas", "snc", "mr", "mme"]);
const wordsOf = (s: string): string[] =>
  norm(s.replace(/\([^)]*\)/g, " "))
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !NOISE.has(t));

/** Vrai quand les mots du prestataire couvrent exactement ceux du bénéficiaire (même mots, ordre libre, « PARE BRISE » = « PAREBRISE »), sans mot en trop. */
function sameName(provider: readonly string[], benef: readonly string[]): boolean {
  const left = [...benef];
  for (const t of provider) {
    const i = left.indexOf(t);
    if (i >= 0) {
      left.splice(i, 1);
      continue;
    }
    let found = false;
    for (let from = 0; from < left.length && !found; from++) {
      let acc = "";
      for (let to = from; to < left.length; to++) {
        acc += left[to];
        if (acc === t && to > from) {
          left.splice(from, to - from + 1);
          found = true;
          break;
        }
        if (acc.length >= t.length) break;
      }
    }
    if (!found) return false;
  }
  return left.length === 0;
}

/** Regroupe les graphies d'un même nom (casse, accents, espaces en trop) sous la graphie la plus fréquente. Clé : nom tel qu'écrit, valeur : nom retenu. */
export function canonicalNames(names: readonly string[]): Map<string, string> {
  const clean = (n: string): string => n.replace(/\s+/g, " ").trim();
  const groups = new Map<string, Map<string, number>>();
  for (const n of names) {
    const key = norm(clean(n));
    const g = groups.get(key) ?? new Map<string, number>();
    g.set(clean(n), (g.get(clean(n)) ?? 0) + 1);
    groups.set(key, g);
  }
  const out = new Map<string, string>();
  for (const [key, g] of groups) {
    const best = [...g.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? key;
    for (const n of names) if (norm(clean(n)) === key) out.set(n, best);
  }
  return out;
}

/** Bénéficiaire lu dans le libellé d'un virement du relevé (« … en Faveur: NOM »), vide si le libellé n'en contient pas. */
export function beneficiaryOf(libelle: string): string {
  const m = /faveur\s*:?\s*(.+)$/i.exec(libelle);
  return m?.[1]?.trim() ?? "";
}

/**
 * Rattache chaque virement du relevé au prestataire dont le nom correspond mot pour mot au bénéficiaire (ordre libre, « PARE BRISE » = « PAREBRISE »).
 * Aucun mot en trop n'est toléré, et un virement ambigu (deux prestataires possibles) reste non rattaché.
 */
export function matchBankToProviders(providers: readonly string[], lines: ReadonlyArray<TrackBank>): Map<string, TrackBank[]> {
  const prov = providers.map((name) => ({ name, words: wordsOf(name) })).filter((p) => p.words.length >= 2 || (p.words[0]?.length ?? 0) >= 6);
  const out = new Map<string, TrackBank[]>();
  for (const line of lines) {
    const benef = wordsOf(beneficiaryOf(line.libelle));
    if (!benef.length) continue;
    const hits = prov.filter((p) => sameName(p.words, benef));
    if (hits.length !== 1 || !hits[0]) continue;
    const list = out.get(hits[0].name) ?? [];
    list.push(line);
    out.set(hits[0].name, list);
  }
  return out;
}

/** Montant minimal pour un rapprochement par le seul montant : en dessous, les coïncidences sont trop fréquentes (6 000 DA, 3 000 DA…). */
export const MIN_AMOUNT_MATCH = 20_000;

/** Montants de paiement d'un prestataire qui peuvent correspondre à un virement : chaque paiement, et les totaux par référence de virement et par date. */
export function paymentAmounts(events: readonly TrackPayment[]): number[] {
  const out = new Set<number>();
  const groups = new Map<string, number>();
  for (const e of events) {
    out.add(r2(e.montant));
    for (const key of [e.ref ? `ref:${e.ref}` : "", e.date ? `date:${e.date}` : ""]) if (key) groups.set(key, r2((groups.get(key) ?? 0) + e.montant));
  }
  for (const v of groups.values()) out.add(v);
  return [...out].filter((v) => v > 0);
}

/**
 * Rattache par le montant les virements que le nom n'a pas permis de retrouver (faute de frappe sur le nom).
 * Un virement n'est rattaché que si son montant (au moins `MIN_AMOUNT_MATCH`) correspond à un paiement d'un seul prestataire.
 */
export function matchBankByAmount(providers: ReadonlyArray<{ name: string; amounts: readonly number[] }>, lines: ReadonlyArray<TrackBank>): Map<string, TrackBank[]> {
  const out = new Map<string, TrackBank[]>();
  for (const line of lines) {
    if (line.montant < MIN_AMOUNT_MATCH) continue;
    const hits = providers.filter((p) => p.amounts.some((a) => Math.abs(a - line.montant) < 0.005));
    if (hits.length !== 1 || !hits[0]) continue;
    const list = out.get(hits[0].name) ?? [];
    list.push({ ...line, byAmount: true });
    out.set(hits[0].name, list);
  }
  return out;
}

const cityOf = (provider: string): string => norm(provider.match(/\(([^)]*)\)/)?.[1] ?? "").replace(/[^a-z0-9]+/g, " ").trim();
const plainCity = (ville: string): string => norm(ville).replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Rattache les virements des fichiers de virements aux prestataires. Un bénéficiaire = un compte : ses mots de nom doivent couvrir ceux du prestataire
 * (graphies proches, « HOUSSEMEDDINE » = « HOUSSEM EDDINE »), et la ville entre parenthèses du prestataire (« (ALGER) ») doit être celle du fichier.
 * Un compte qui correspond à plusieurs prestataires, ou un prestataire sans ville qui correspond à plusieurs comptes, n'est pas rattaché (ambigu).
 */
export function matchTransfersToProviders(providers: readonly string[], transfers: readonly TrackTransfer[]): Map<string, TrackTransfer[]> {
  const groups = new Map<string, TrackTransfer[]>();
  for (const t of transfers) {
    const key = t.compte.trim() || `nom:${norm(t.nom)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const wordsOfProvider = new Map(providers.map((p) => [p, wordsOf(p)] as const));
  const candidates = new Map<string, string[]>();
  for (const [key, list] of groups) {
    const benef = wordsOf(list[0]?.nom ?? "");
    const ville = plainCity(list[0]?.ville ?? "");
    const hits = providers.filter((p) => {
      const words = wordsOfProvider.get(p) ?? [];
      if (!words.length || !sameName(words, benef)) return false;
      const city = cityOf(p);
      return !city || (ville !== "" && (ville.includes(city) || city.includes(ville)));
    });
    if (hits.length) candidates.set(key, hits);
  }
  const perProvider = new Map<string, string[]>();
  for (const [key, hits] of candidates) {
    if (hits.length !== 1) continue;
    const provider = hits[0] ?? "";
    perProvider.set(provider, [...(perProvider.get(provider) ?? []), key]);
  }
  const out = new Map<string, TrackTransfer[]>();
  for (const [provider, keys] of perProvider) {
    if (keys.length > 1 && !cityOf(provider)) continue;
    out.set(provider, keys.flatMap((key) => groups.get(key) ?? []).sort((a, b) => a.month.localeCompare(b.month)));
  }
  return out;
}
