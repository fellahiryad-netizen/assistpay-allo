"use client";

import { GapDetail } from "@/features/caar/components/gap-detail";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addCaarAgenceAction, previewCaarAction, saveCaarAction } from "@/app/actions/caar-actions";
import { FileDrop } from "@/components/common/file-drop";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CAAR_BRANCHES } from "@/features/caar/schemas";
import { RESEAU_LABELS, reseauSucc, type ReseauSucc } from "@/features/caar/data/reseau";
import type { CaarPreview } from "@/features/caar/services/caar-service";
import { MONTHS_FR } from "@/utils/dates";
import { formatDA } from "@/utils/format";

type Preview = CaarPreview;

/** Dépôt d'un fichier de production : aperçu du contrôle, puis enregistrement pour le mois et la succursale choisis. */
export function CaarImporter({ year, month }: Readonly<{ year: number; month: number }>): React.JSX.Element {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [annee, setAnnee] = useState(String(year));
  const [mois, setMois] = useState(String(month));
  const [succursale, setSuccursale] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function choose(chosen: File): void {
    setError(null);
    setPreview(null);
    setFile(chosen);
    const form = new FormData();
    form.set("file", chosen);
    startTransition(async () => {
      const result = await previewCaarAction(form);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setPreview(result.data);
      if (result.data.period) {
        setAnnee(String(result.data.period.annee));
        setMois(String(result.data.period.mois));
      }
      if (result.data.succursale) setSuccursale(result.data.succursale);
    });
  }

  function addAgency(code: string, succ: ReseauSucc, type: "AGD" | "AGA", directeur: string): void {
    if (!file) return;
    setError(null);
    startTransition(async () => {
      const result = await addCaarAgenceAction({ code, succ, type, directeur, adresse: "", wilaya: "", fichier: file.name });
      if (!result.success) {
        setError(result.error);
        return;
      }
      choose(file);
    });
  }

  function save(): void {
    if (!file) return;
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("annee", annee);
    form.set("mois", mois);
    form.set("succursale", succursale);
    startTransition(async () => {
      const result = await saveCaarAction(form);
      if (result.success) router.push(`/caar/${result.data.id}`);
      else setError(result.error);
    });
  }

  const own = reseauSucc(succursale);
  const foreign = own && preview ? preview.agences.filter((entry) => entry.succ && entry.succ !== own) : [];
  const unknown = preview ? preview.agences.filter((entry) => !entry.succ) : [];
  const declared = preview?.declared;
  const gap = declared ? Math.round((preview.totals.prime - declared.prime) * 100) / 100 : 0;

  return (
    <div className="flex flex-col gap-4">
      <FileDrop label={pending && !preview ? "Contrôle en cours…" : "Déposez le fichier de production de la succursale"} hint="Colonnes reconnues automatiquement : agence, police, assuré, immatriculation, effet, échéance, formule, prime nette" disabled={pending} onFile={choose} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {preview ? (
        <Card className="flex flex-col gap-4 p-4">
          <div>
            <p className="font-semibold">{file?.name}</p>
            <p className="text-sm text-muted-foreground">
              Onglet « {preview.sheet} » · {preview.stats.lignes} lignes lues · {preview.totals.n} polices retenues · {preview.stats.excluded} exclues · {preview.anomalies} ligne(s) à faire corriger
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            {(
              [
                ["Prime nette", preview.totals.prime],
                ["Part ALLO 47 %", preview.totals.allo],
                ["Avance 90 % HT", preview.totals.av],
                ["TVA 19 %", preview.totals.tva],
                ["TTC à facturer", preview.totals.ttc],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="rounded-md bg-muted/50 p-2">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="font-semibold tabular-nums">{formatDA(value)}</p>
              </div>
            ))}
          </div>
          {declared ? (
            <Notice tone={Math.abs(gap) < 1 ? "success" : "warning"}>
              Total déclaré dans le fichier (ligne {declared.line}) : {formatDA(declared.prime)}. {Math.abs(gap) < 1 ? "Identique au total recalculé." : `Écart avec le total recalculé : ${formatDA(gap)}.`}
            </Notice>
          ) : null}
          {preview.gap ? <GapDetail gap={preview.gap} /> : null}
          {unknown.length ? (
            <div className="flex flex-col gap-2 rounded-md border p-3">
              <p className="text-sm font-medium">Agences absentes du réseau : à ajouter pour garder leur traçabilité (qui l&apos;a ajoutée, quand, dans quel fichier).</p>
              {unknown.map((entry) => (
                <NewAgencyRow key={entry.agence} code={entry.agence} lignes={entry.n} defaultSucc={own} disabled={pending} onAdd={addAgency} />
              ))}
            </div>
          ) : null}
          {(preview.stats.kinds.PART_ZERO ?? 0) > 0 ? (
            <Notice tone="warning">
              {preview.stats.kinds.PART_ZERO} police(s) dont la part ALLO 47 % ou l&apos;avance 90 % est à 0 dans leur fichier alors que la prime n&apos;est pas nulle : à vérifier avec la succursale (quittance non payée ?). Nos totaux restent calculés à partir de la prime nette.
            </Notice>
          ) : null}
          {preview.impayees.n > 0 ? (
            <Notice tone="warning">
              {preview.impayees.n} police(s) impayée(s) (colonne « SORT » ou « Prime impayée ») pour {formatDA(preview.impayees.prime)} de prime nette : elles sont écartées de l&apos;avance 90 % et conservées à l&apos;enregistrement dans l&apos;onglet « Impayées (suivi des 10 %) » pour être retrouvées dans la régularisation.
            </Notice>
          ) : null}
          {own ? (
            foreign.length === 0 && unknown.length === 0 ? (
              <Notice tone="success">Réseau CAAR : toutes les agences du fichier appartiennent à la succursale {RESEAU_LABELS[own]}.</Notice>
            ) : (
              <Notice tone="warning">
                Réseau CAAR :{" "}
                {foreign.length ? `${foreign.length} agence(s) d'une autre succursale que ${RESEAU_LABELS[own]} : ${foreign.map((entry) => `${entry.agence} (${entry.succ ? RESEAU_LABELS[entry.succ] : "?"}, ${entry.n} ligne${entry.n > 1 ? "s" : ""})`).join(", ")}. ` : ""}
                {unknown.length ? `${unknown.length} code(s) absent(s) du réseau : ${unknown.map((entry) => `${entry.agence} (${entry.n} ligne${entry.n > 1 ? "s" : ""})`).join(", ")}.` : ""}
              </Notice>
            )
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field id="caar-succ" label="Succursale">
              <NativeSelect id="caar-succ" value={succursale} onChange={(event) => setSuccursale(event.target.value)}>
                <option value="">Choisir…</option>
                {CAAR_BRANCHES.map((branch) => (
                  <option key={branch} value={branch}>
                    {branch}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="caar-mois" label="Mois de production">
              <NativeSelect id="caar-mois" value={mois} onChange={(event) => setMois(event.target.value)}>
                {MONTHS_FR.map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="caar-annee" label="Année">
              <Input id="caar-annee" type="number" min={2020} max={2100} value={annee} onChange={(event) => setAnnee(event.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button onClick={save} disabled={pending || !succursale}>
              {pending ? "Enregistrement…" : "Enregistrer le contrôle"}
            </Button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

/** Ligne d'ajout d'une agence absente du réseau : succursale, type et nom du directeur ou de l'agent (facultatif). */
export function NewAgencyRow({ code, lignes, defaultSucc, disabled, onAdd }: Readonly<{ code: string; lignes: number; defaultSucc: ReseauSucc | null; disabled: boolean; onAdd: (code: string, succ: ReseauSucc, type: "AGD" | "AGA", directeur: string) => void }>): React.JSX.Element {
  const [succ, setSucc] = useState<ReseauSucc | "">(defaultSucc ?? "");
  const [type, setType] = useState<"AGD" | "AGA">("AGD");
  const [directeur, setDirecteur] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <span className="min-w-28 font-medium">
        {code} <span className="font-normal text-muted-foreground">({lignes} ligne{lignes > 1 ? "s" : ""})</span>
      </span>
      <NativeSelect aria-label={`Succursale de l'agence ${code}`} value={succ} onChange={(event) => setSucc(event.target.value as ReseauSucc | "")}>
        <option value="">Succursale…</option>
        {(Object.keys(RESEAU_LABELS) as ReseauSucc[]).map((key) => (
          <option key={key} value={key}>
            {RESEAU_LABELS[key]}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect aria-label={`Type de l'agence ${code}`} value={type} onChange={(event) => setType(event.target.value === "AGA" ? "AGA" : "AGD")}>
        <option value="AGD">Agence directe</option>
        <option value="AGA">Agent général agréé</option>
      </NativeSelect>
      <Input aria-label={`Directeur ou agent de l'agence ${code}`} placeholder="Directeur / agent (facultatif)" value={directeur} onChange={(event) => setDirecteur(event.target.value)} className="w-56" />
      <Button type="button" variant="outline" disabled={disabled || !succ} onClick={() => succ && onAdd(code, succ, type, directeur)}>
        Ajouter au réseau
      </Button>
    </div>
  );
}
