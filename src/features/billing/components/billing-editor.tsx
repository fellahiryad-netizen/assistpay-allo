"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ClipboardPaste, Plus, Save, X } from "lucide-react";
import { prepareBillingAction, saveBillingAction } from "@/app/actions/billing-actions";
import { Notice } from "@/components/common/notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ALL_CLIENTS, BDG_OVERRIDE_KEYS, bdgBases, BDG_TYPES, BRANCHES, CLIENT_LABELS, CLIENTS, PRESETS, presetById, presetFits, type BillingRow } from "@/features/billing/config";
import { PassifAnnexePanel } from "@/features/billing/components/passif-annexe-panel";
import { InvoiceDocument } from "@/features/billing/components/invoice-document";
import { bdgWarnings, columnLabel, computeBilling, periodLabel, visibleColumns } from "@/features/billing/services/billing-calc";
import { annexeTotals, type PassifDossier } from "@/features/billing/lib/passif-annexe";
import type { BillingDraft } from "@/features/billing/types";
import { amountInWords } from "@/utils/amounts";
import { cn } from "@/utils/cn";
import { formatDA } from "@/utils/format";

/** Propriétés de l'éditeur de facture. */
export interface BillingEditorProps {
  initial: BillingDraft;
  issuedId?: string;
  canEdit: boolean;
  /** Limite le choix aux factures BDG (onglet BDG) ou BDG GAM. */
  scope?: "all" | "bdg" | "gam";
  /** Partenaires arrêtés : retirés du choix pour une nouvelle facture (une facture déjà émise reste modifiable). */
  stoppedClients?: readonly string[];
}

/** Facture TPA : renseignements du client, imprimés au-dessus du tableau. */
const TPA_FIELDS: ReadonlyArray<[string, string]> = [
  ["sinistre", "Sinistre N°"],
  ["nom", "Nom"],
  ["prenom", "Prénom"],
  ["immat", "Immatriculation"],
  ["modele", "Véhicule (modèle)"],
];

const DETAIL_FIELDS: ReadonlyArray<[string, string]> = [
  ["date", "Date et heure d'intervention"],
  ["type", "Type de prestation"],
  ["immat", "Immatriculation"],
  ["modele", "Modèle du véhicule"],
  ["lieu", "Lieu de prise en charge"],
  ["dest", "Destination"],
];

/** Éditeur de facture : modèle du client, lignes, totaux et aperçu en direct ; enregistrement au Crédit. */
export function BillingEditor({ initial, issuedId, canEdit, scope = "all", stoppedClients = [] }: Readonly<BillingEditorProps>): React.JSX.Element {
  const router = useRouter();
  const [draft, setDraft] = useState<BillingDraft>(initial);
  const [motif, setMotif] = useState("");
  const [paste, setPaste] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(
    initial.fromPrev ? { tone: "info", text: `Lignes reprises de la facture ${initial.fromPrev} : mettez à jour les montants.` } : null,
  );
  const [pending, startTransition] = useTransition();
  const preset = presetById(draft.preset);
  const columns = visibleColumns(draft);
  const { rows, totals } = useMemo(() => computeBilling(draft), [draft]);
  const warnings = useMemo(() => bdgWarnings(draft), [draft]);
  const bases = useMemo(() => {
    const auto = bdgBases(draft.rows, draft.details);
    const lines = bdgBases(draft.rows);
    return { ...auto, sumDeb: lines.debHT, sumNb: lines.nb };
  }, [draft.rows, draft.details]);
  const editable = canEdit;
  const clientKeys = Object.keys(CLIENTS).filter((key) => key === draft.client || !stoppedClients.includes(key));
  const presetChoices = PRESETS.filter((entry) => presetFits(entry, draft.client) && (scope === "bdg" ? entry.m === "bdgpair" : scope === "gam" ? entry.m === "bdggam" : true));

  function set<K extends keyof BillingDraft>(key: K, value: BillingDraft[K]): void {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function setRow(index: number, key: string, value: string): void {
    setDraft((current) => ({ ...current, rows: current.rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)) }));
  }

  function reload(presetId: string, client?: string, bdgType?: BillingDraft["bdgType"]): void {
    startTransition(async () => {
      const result = await prepareBillingAction({ preset: presetId, client, bdgType });
      if (result.success) {
        setDraft(result.data);
        setMessage(result.data.fromPrev ? { tone: "info", text: `Lignes reprises de la facture ${result.data.fromPrev} : mettez à jour les montants.` } : null);
      } else setMessage({ tone: "error", text: result.error });
    });
  }

  function applyPaste(): void {
    if (!paste) return;
    const keys = columns.filter((col) => !col.calc && !col.nopaste).map((col) => col.k);
    const added: BillingRow[] = paste
      .split(/\r?\n/)
      .map((line) => line.split("\t"))
      .filter((cells) => cells.some((cellValue) => cellValue.trim()))
      .map((cells) => {
        // Facture BDG : les lignes collées reprennent le frais par dossier fixe (800 DA HT), la colonne n'étant pas collée.
        const row: BillingRow = preset.m === "bdgpair" ? { pu: "800" } : {};
        keys.forEach((key, index) => {
          row[key] = (cells[index] ?? "").trim();
        });
        return row;
      })
      // On écarte seulement l'en-tête du tableau et la ligne de total : les agences dont le nom commence par « AGENCE » restent.
      .filter((row) => {
        const first = (row[keys[0] ?? ""] ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        return !/^(total|etiquettes? de lignes?$)/.test(first) && first !== "agence" && first !== "agences";
      });
    if (!added.length) {
      setMessage({ tone: "error", text: "Rien à coller." });
      return;
    }
    setDraft((current) => ({ ...current, rows: [...current.rows.filter((row) => keys.some((key) => String(row[key] ?? "").trim())), ...added] }));
    setPaste(null);
    setMessage({ tone: "success", text: `${added.length} ligne(s) ajoutée(s).` });
  }

  function applyAnnexe(dossiers: PassifDossier[]): void {
    const totals = annexeTotals(dossiers);
    setDraft((current) => {
      const first = current.rows[0] ?? {};
      const row: BillingRow = { ...first, des: first.des || preset.row?.des || "", nb: String(totals.nb), ht: String(totals.ht) };
      return { ...current, annexe: dossiers, rows: [row] };
    });
    setMessage({ tone: "success", text: `${totals.nb} dossiers rattachés à la facture : le nombre de dossiers et le montant HT sont mis à jour.` });
  }

  function save(): void {
    startTransition(async () => {
      const result = await saveBillingAction({ draft, issuedId, motif: issuedId ? motif : undefined });
      if (!result.success) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      router.push(`/facturation/${result.data.id}?enregistre=1`);
    });
  }

  const text = (key: "num" | "num2" | "date" | "objet" | "perTxt" | "bc" | "origine" | "destination", label: string, type = "text"): React.JSX.Element => (
    <Field id={`fx-${key}`} label={label}>
      <Input id={`fx-${key}`} type={type} value={draft[key]} disabled={!editable} onChange={(event) => set(key, event.target.value)} />
    </Field>
  );

  return (
    <div className="grid grid-cols-1 gap-5 2xl:grid-cols-2">
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4 sm:pt-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {scope === "all" ? (
              <>
                <Field id="fx-client" label="Partenaire">
                  <NativeSelect
                    id="fx-client"
                    value={draft.client}
                    disabled={!editable || Boolean(issuedId)}
                    onChange={(event) => {
                      // Une refacturation reste une refacturation quand on change de partenaire.
                      const first = preset.c === ALL_CLIENTS ? preset : PRESETS.find((entry) => entry.c === event.target.value);
                      if (first) reload(first.id, event.target.value);
                    }}
                  >
                    {clientKeys.map((key) => (
                      <option key={key} value={key}>
                        {CLIENT_LABELS[key] ?? key}
                        {stoppedClients.includes(key) ? " (arrêté)" : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id="fx-preset" label="Modèle de facture">
                  <NativeSelect id="fx-preset" value={draft.preset} disabled={!editable || Boolean(issuedId)} onChange={(event) => reload(event.target.value, draft.client)}>
                    {presetChoices.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.lbl}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </>
            ) : (
              <Field id="fx-preset" label={scope === "bdg" ? "Partenaire BDG" : "Facture globale"}>
                <NativeSelect id="fx-preset" value={draft.preset} disabled={!editable || Boolean(issuedId)} onChange={(event) => reload(event.target.value)}>
                  {(scope === "bdg"
                    ? [
                        ["c_bdg", "CAAT – par succursale"],
                        ["t_bdg", "TRUST – par dossier (800 DA HT de frais)"],
                      ]
                    : [
                        ["g_bdgab_c", "Conventionnelle"],
                        ["g_bdgab_t", "Takaful"],
                      ]
                  ).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            {preset.m === "bdgpair" ? (
              <Field id="fx-bdg" label="Type de facture BDG">
                <NativeSelect
                  id="fx-bdg"
                  value={draft.bdgType}
                  disabled={!editable || Boolean(issuedId)}
                  onChange={(event) => reload(draft.preset, draft.client, event.target.value === "deb" ? "deb" : event.target.value === "fra" ? "fra" : "pair")}
                >
                  {Object.entries(BDG_TYPES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            {preset.m !== "bdgpair" || draft.bdgType !== "fra" ? text("num", preset.m === "bdgpair" ? "N° facture débours" : "N° de facture") : null}
            {preset.m === "bdgpair" && draft.bdgType !== "deb" ? text("num2", "N° facture frais de gestion") : null}
            {text("date", "Date de facture", "date")}
            {text("objet", preset.objLbl ?? "Honoraire / objet")}
            <Field id="fx-per" label="Mois concerné">
              <Input
                id="fx-per"
                type="month"
                value={draft.per}
                disabled={!editable}
                onChange={(event) => setDraft((current) => ({ ...current, per: event.target.value, perTxt: periodLabel(event.target.value) }))}
              />
            </Field>
            {text("perTxt", preset.perTitle || (preset.m === "caar" ? "Mois de" : "Période (texte affiché)"))}
            {preset.m === "tpa" ? (
              <>
                <Field id="fx-tpa-cie" label="Compagnie" className="sm:col-span-2">
                  <NativeSelect id="fx-tpa-cie" value={draft.client} disabled={!editable || Boolean(issuedId)} onChange={(event) => reload(preset.id, event.target.value)}>
                    {clientKeys
                      .filter((key) => key !== "AUTRE")
                      .map((key) => (
                        <option key={key} value={key}>
                          {CLIENT_LABELS[key] ?? key}
                        </option>
                      ))}
                  </NativeSelect>
                </Field>
                <p className="text-sm font-semibold sm:col-span-2">Renseignements du client</p>
                {TPA_FIELDS.map(([key, label]) => (
                  <Field key={key} id={`fx-tpa-${key}`} label={label}>
                    <Input id={`fx-tpa-${key}`} value={draft.details[key] ?? ""} disabled={!editable} onChange={(event) => set("details", { ...draft.details, [key]: event.target.value })} />
                  </Field>
                ))}
              </>
            ) : null}
            {preset.m === "refact" ? (
              <>
                <Field id="fx-refact-cie" label="Compagnie à refacturer" className="sm:col-span-2">
                  <NativeSelect id="fx-refact-cie" value={draft.client} disabled={!editable || Boolean(issuedId)} onChange={(event) => reload(preset.id, event.target.value)}>
                    {clientKeys
                      .filter((key) => key !== "AUTRE")
                      .map((key) => (
                        <option key={key} value={key}>
                          {CLIENT_LABELS[key] ?? key}
                        </option>
                      ))}
                  </NativeSelect>
                </Field>
                <Field id="fx-succ" label="Succursale">
                  {BRANCHES[draft.client] ? (
                    <NativeSelect id="fx-succ" value={draft.succ} disabled={!editable} onChange={(event) => set("succ", event.target.value)}>
                      <option value="">—</option>
                      {(BRANCHES[draft.client] ?? []).map((branch) => (
                        <option key={branch} value={branch}>
                          {branch}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input id="fx-succ" value={draft.succ} disabled={!editable} onChange={(event) => set("succ", event.target.value)} />
                  )}
                </Field>
                <Field id="fx-agence" label="Agence N°">
                  <Input id="fx-agence" value={draft.details.agence ?? ""} disabled={!editable} onChange={(event) => set("details", { ...draft.details, agence: event.target.value })} />
                </Field>
              </>
            ) : null}
            {preset.succ ? (
              <Field id="fx-succ" label="Succursale">
                <NativeSelect id="fx-succ" value={draft.succ} disabled={!editable} onChange={(event) => set("succ", event.target.value)}>
                  <option value="">—</option>
                  {(preset.succList ?? BRANCHES[draft.client] ?? []).map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            {preset.bc ? text("bc", "Bon de commande N°") : null}
            {preset.route ? (
              <>
                {text("origine", "Origine")}
                {text("destination", "Destination")}
              </>
            ) : null}
            {issuedId && !draft.caarProd ? (
              <Notice tone="info" className="sm:col-span-2">
                Vous rouvrez la facture initiale : tous les détails (lignes, montants, dates, numéros, coordonnées) sont modifiables. L'ancienne version reste dans l'historique de la facture, avec le motif.
              </Notice>
            ) : null}
            {issuedId && draft.caarProd ? (
              <Notice tone="info" className="sm:col-span-2">
                Les lignes par agence ci-dessous sont le TCD de la production : supprimez, ajoutez ou corrigez ici, et la production, ses totaux et son historique suivent avec la facture.
              </Notice>
            ) : null}
            {issuedId ? (
              <Field id="fx-motif" label="Motif de la rectification (obligatoire)" className="sm:col-span-2">
                <Input id="fx-motif" value={motif} onChange={(event) => setMotif(event.target.value)} placeholder="Ex. erreur de montant signalée par le partenaire" />
              </Field>
            ) : null}
          </div>
          {preset.details ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {DETAIL_FIELDS.map(([key, label]) => (
                <Field key={key} id={`fx-d-${key}`} label={label}>
                  <Input id={`fx-d-${key}`} value={draft.details[key] ?? ""} disabled={!editable} onChange={(event) => set("details", { ...draft.details, [key]: event.target.value })} />
                </Field>
              ))}
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Lignes de la facture</p>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-max text-sm">
                <thead className="bg-muted/60 text-xs text-muted-foreground">
                  <tr>
                    {columns.map((col) => (
                      <th key={col.k} className={col.t ? "px-2 py-2 text-right" : "px-2 py-2 text-left"}>
                        {columnLabel(preset, col)}
                      </th>
                    ))}
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {draft.rows.map((row, index) => (
                    <tr key={index} className={cn("border-t", warnings.some((w) => w.row === index) && "bg-destructive/10")}>
                      {columns.map((col) => (
                        <td key={col.k} className="px-1 py-1">
                          {col.calc ? (
                            <span className="block px-2 text-right tabular-nums text-muted-foreground">{formatDA(Number(rows[index]?.[col.k] ?? 0))}</span>
                          ) : (
                            <Input
                              aria-label={columnLabel(preset, col)}
                              className={col.t ? "h-8 text-right text-xs" : "h-8 text-xs"}
                              inputMode={col.t ? "decimal" : undefined}
                              value={row[col.k] ?? ""}
                              placeholder={col.k === "pu" ? "800" : undefined}
                              disabled={!editable}
                              onChange={(event) => setRow(index, col.k, event.target.value)}
                            />
                          )}
                        </td>
                      ))}
                      <td className="px-1">
                        {editable ? (
                          <button
                            type="button"
                            aria-label="Supprimer la ligne"
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                            onClick={() => setDraft((current) => ({ ...current, rows: current.rows.length > 1 ? current.rows.filter((_, i) => i !== index) : [{}] }))}
                          >
                            <X className="size-4" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {warnings.length ? (
              <div role="alert" className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm font-medium text-destructive">
                <p className="mb-1">À vérifier avant d&apos;enregistrer :</p>
                <ul className="list-disc pl-5">
                  {warnings.map((warning, index) => (
                    <li key={index}>{warning.text}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {editable ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setDraft((current) => ({ ...current, rows: [...current.rows, preset.m === "bdgpair" ? { pu: "800", nb: draft.client === "TRUST" ? "1" : "" } : {}] }))}>
                  <Plus />
                  Ajouter une ligne
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setPaste(paste === null ? "" : null)}>
                  <ClipboardPaste />
                  Coller depuis Excel
                </Button>
              </div>
            ) : null}
            {paste !== null ? (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">
                  Copiez les lignes dans Excel, colonnes dans cet ordre : {columns.filter((col) => !col.calc && !col.nopaste).map((col) => columnLabel(preset, col)).join(" · ")}, puis collez-les ici.
                </p>
                <textarea rows={4} value={paste} onChange={(event) => setPaste(event.target.value)} className="w-full rounded-md border border-input bg-card px-3 py-2 font-mono text-xs" aria-label="Lignes copiées depuis Excel" />
                <div>
                  <Button type="button" size="sm" onClick={applyPaste}>
                    Ajouter ces lignes
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
          <Field id="fx-notes" label="Mentions sous le tableau (liste jointe, contrat, annexe…)">
            <textarea id="fx-notes" rows={2} value={draft.notes} disabled={!editable} onChange={(event) => set("notes", event.target.value)} className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm" />
          </Field>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Coordonnées du partenaire (RC, NIF, NIS…) — modifiables</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  ["nom", "Raison sociale"],
                  ["adresse", "Adresse"],
                  ["tel", "Téléphone"],
                  ["rc", "RC"],
                  ["nif", "NIF"],
                  ["nis", "NIS"],
                  ["ai", "Art. d'imposition"],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} id={`fx-cli-${key}`} label={label}>
                  <Input id={`fx-cli-${key}`} value={draft.cli[key]} disabled={!editable} onChange={(event) => set("cli", { ...draft.cli, [key]: event.target.value })} />
                </Field>
              ))}
            </div>
          </details>
          {preset.m === "refglob" ? <PassifAnnexePanel annexe={draft.annexe} issuedId={issuedId} client={draft.client} editable={editable} onApply={applyAnnexe} onRemove={() => setDraft((current) => ({ ...current, annexe: undefined }))} /> : null}
          {preset.nature === "Production Refacturation" && preset.m !== "refglob" ? (
            <Notice tone="info">Refacturation sans fichier à joindre : le détail est celui des lignes saisies ci-dessus. Pour joindre un fichier Excel de détail, choisissez le modèle « avec fichier Excel de détail à joindre ».</Notice>
          ) : null}
          {preset.m === "bdgpair" ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {draft.bdgType !== "fra" ? (
                <div className="flex flex-col gap-2 rounded-md border p-3">
                  <p className="text-sm font-semibold">Débours</p>
                  <Field id="fx-deb-ht" label="Montant des débours HT (laisser vide = somme des lignes)">
                    <Input id="fx-deb-ht" inputMode="decimal" className="text-right" placeholder={formatDA(bases.sumDeb)} value={draft.details[BDG_OVERRIDE_KEYS.debours] ?? ""} disabled={!editable} onChange={(event) => set("details", { ...draft.details, [BDG_OVERRIDE_KEYS.debours]: event.target.value })} />
                  </Field>
                  <p className="text-sm">
                    Facture débours TTC : <strong className="tabular-nums">{formatDA(totals.deb?.ttc ?? 0)}</strong> <span className="text-muted-foreground">(HT {formatDA(totals.deb?.ht ?? 0)} + TVA {formatDA(totals.deb?.tva ?? 0)})</span>
                  </p>
                </div>
              ) : null}
              {draft.bdgType !== "deb" ? (
                <div className="flex flex-col gap-2 rounded-md border p-3">
                  <p className="text-sm font-semibold">Frais de gestion</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field id="fx-fra-nb" label="Nombre de dossiers (vide = lignes)">
                      <Input id="fx-fra-nb" inputMode="numeric" className="text-right" placeholder={String(bases.sumNb)} value={draft.details[BDG_OVERRIDE_KEYS.dossiers] ?? ""} disabled={!editable} onChange={(event) => set("details", { ...draft.details, [BDG_OVERRIDE_KEYS.dossiers]: event.target.value })} />
                    </Field>
                    <Field id="fx-fra-pu" label="Frais par dossier HT">
                      <Input id="fx-fra-pu" inputMode="decimal" className="text-right" placeholder="800" value={draft.details[BDG_OVERRIDE_KEYS.unit] ?? ""} disabled={!editable} onChange={(event) => set("details", { ...draft.details, [BDG_OVERRIDE_KEYS.unit]: event.target.value })} />
                    </Field>
                  </div>
                  <p className="text-sm">
                    {bases.nb} dossier(s) × {formatDA(bases.unit)} HT = <strong className="tabular-nums">{formatDA(totals.fra?.ht ?? 0)} HT</strong>
                  </p>
                  <p className="text-sm">
                    Facture frais TTC : <strong className="tabular-nums">{formatDA(totals.fra?.ttc ?? 0)}</strong> <span className="text-muted-foreground">(TVA {formatDA(totals.fra?.tva ?? 0)})</span>
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="rounded-md bg-muted/50 p-3">
            {totals.lines.map(([label, value, strong]) => (
              <div key={label} className={strong ? "flex justify-between border-t pt-1 font-semibold" : "flex justify-between text-sm"}>
                <span>{label}</span>
                <span className="tabular-nums">{formatDA(value)}</span>
              </div>
            ))}
            <p className="mt-2 text-xs text-muted-foreground">En lettres : {amountInWords(totals.ttc)}</p>
          </div>
          {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {issuedId ? (
              <Link href={`/facturation/${issuedId}`} className={buttonVariants({ variant: "ghost" })}>
                Annuler
              </Link>
            ) : null}
            {editable ? (
              <Button type="button" onClick={save} disabled={pending}>
                <Save />
                {issuedId ? "Enregistrer la rectification" : "Enregistrer et ajouter au Crédit"}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-lg border bg-muted p-3">
        <div className="origin-top-left scale-75">
          <InvoiceDocument draft={draft} />
        </div>
      </div>
    </div>
  );
}
