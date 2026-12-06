"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Archive, Pencil, Plus, RotateCcw } from "lucide-react";
import { archiveCaarAgenceAction, saveCaarAgenceAction } from "@/app/actions/caar-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { RESEAU_LABELS, type ReseauSucc } from "@/features/caar/data/reseau";
import type { CaarReseauRow } from "@/features/caar/lib/reseau-merge";
import { cn } from "@/utils/cn";

interface Form {
  ancienCode: string;
  code: string;
  succ: string;
  type: "AGD" | "AGA";
  directeur: string;
  adresse: string;
  wilaya: string;
}

const EMPTY: Form = { ancienCode: "", code: "", succ: "", type: "AGD", directeur: "", adresse: "", wilaya: "" };
const SUCCS = Object.keys(RESEAU_LABELS) as ReseauSucc[];
const isSucc = (value: string): value is ReseauSucc => (SUCCS as string[]).includes(value);
const ORIGINE: Record<CaarReseauRow["origine"], string> = { fichier: "Fichier CAAR", ajout: "Ajoutée", modifiee: "Modifiée" };

/** Réseau CAAR : recherche, filtre par succursale, ajout, modification et retrait des agences (avec journal). */
export function CaarReseauTable({ rows, canEdit }: Readonly<{ rows: CaarReseauRow[]; canEdit: boolean }>): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [succ, setSucc] = useState("");
  const [showArchived, setShowArchived] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => (showArchived || !row.archive) && (!succ || row.succ === succ) && (!needle || `${row.code} ${row.directeur} ${row.adresse} ${row.wilaya}`.toLowerCase().includes(needle)));
  }, [rows, search, succ, showArchived]);

  function submit(): void {
    if (!form) return;
    setError("");
    if (!isSucc(form.succ)) {
      setError("Choisissez la succursale.");
      return;
    }
    const succursale = form.succ;
    startTransition(async () => {
      const result = await saveCaarAgenceAction({ ancienCode: form.ancienCode, code: form.code, succ: succursale, type: form.type, directeur: form.directeur, adresse: form.adresse, wilaya: form.wilaya, fichier: "" });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setForm(null);
      router.refresh();
    });
  }

  function archive(row: CaarReseauRow, value: boolean): void {
    setError("");
    startTransition(async () => {
      const result = await archiveCaarAgenceAction({ code: row.code, archive: value });
      if (!result.success) setError(result.error);
      else router.refresh();
    });
  }

  const set = (key: keyof Form, value: string): void => setForm((current) => (current ? { ...current, [key]: key === "type" ? (value === "AGA" ? "AGA" : "AGD") : value } : current));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 text-sm">
        {SUCCS.map((key) => (
          <button key={key} type="button" aria-pressed={succ === key} onClick={() => setSucc(succ === key ? "" : key)} className={cn("rounded-full border bg-card px-3 py-1", succ === key && "bg-primary text-primary-foreground")}>
            {RESEAU_LABELS[key]} · {rows.filter((row) => row.succ === key && !row.archive).length}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Au contrôle d&apos;un fichier, chaque code agence est comparé à ce réseau : une agence d&apos;une autre succursale ou absente du réseau est signalée.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field id="caar-search" label="Rechercher (code, nom, adresse)">
          <Input id="caar-search" value={search} onChange={(event) => setSearch(event.target.value)} className="w-64" />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
          Afficher les agences fermées
        </label>
        {canEdit ? (
          <Button type="button" onClick={() => { setError(""); setForm({ ...EMPTY, succ }); }}>
            <Plus />
            Ajouter une agence
          </Button>
        ) : null}
      </div>
      {error ? <Notice tone="warning">{error}</Notice> : null}
      {form ? (
        <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <p className="text-sm font-semibold sm:col-span-2 lg:col-span-3">{form.ancienCode ? `Modifier l'agence ${form.ancienCode}` : "Nouvelle agence"}</p>
          <Field id="caar-code" label="Code">
            <Input id="caar-code" value={form.code} onChange={(event) => set("code", event.target.value)} />
          </Field>
          <Field id="caar-succ" label="Succursale de l'agence">
            <NativeSelect id="caar-succ" value={form.succ} onChange={(event) => set("succ", event.target.value)}>
              <option value="">Choisir…</option>
              {SUCCS.map((key) => (
                <option key={key} value={key}>
                  {RESEAU_LABELS[key]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="caar-type" label="Type">
            <NativeSelect id="caar-type" value={form.type} onChange={(event) => set("type", event.target.value)}>
              <option value="AGD">Agence directe</option>
              <option value="AGA">Agent général agréé</option>
            </NativeSelect>
          </Field>
          <Field id="caar-dir" label="Directeur / agent">
            <Input id="caar-dir" value={form.directeur} onChange={(event) => set("directeur", event.target.value)} />
          </Field>
          <Field id="caar-adr" label="Adresse">
            <Input id="caar-adr" value={form.adresse} onChange={(event) => set("adresse", event.target.value)} />
          </Field>
          <Field id="caar-wil" label="Wilaya">
            <Input id="caar-wil" value={form.wilaya} onChange={(event) => set("wilaya", event.target.value)} />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="button" onClick={submit} disabled={pending}>
              Enregistrer
            </Button>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>
              Annuler
            </Button>
          </div>
        </Card>
      ) : null}
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="p-2 font-medium">Code</th>
              <th className="p-2 font-medium">Directeur / agent</th>
              <th className="p-2 font-medium">Succursale</th>
              <th className="p-2 font-medium">Type</th>
              <th className="p-2 font-medium">Adresse</th>
              <th className="p-2 font-medium">Wilaya</th>
              <th className="p-2 font-medium">Origine</th>
              {canEdit ? <th className="p-2 text-right font-medium">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.code} className={cn("border-t", row.archive && "text-muted-foreground line-through")}>
                <td className="p-2 font-medium tabular-nums">{row.code}</td>
                <td className="p-2">{row.directeur || "—"}</td>
                <td className="p-2">{RESEAU_LABELS[row.succ]}</td>
                <td className="p-2">{row.type === "AGA" ? "Agent agréé" : "Agence directe"}</td>
                <td className="p-2">{row.adresse || "—"}</td>
                <td className="p-2">{row.wilaya || "—"}</td>
                <td className="p-2" title={row.majPar ? `${row.majPar} · ${row.majLe.slice(0, 10)}${row.fichier ? ` · ${row.fichier}` : ""}` : undefined}>
                  {ORIGINE[row.origine]}
                  {row.archive ? " · fermée" : ""}
                </td>
                {canEdit ? (
                  <td className="p-2 text-right">
                    <Button type="button" size="sm" variant="ghost" aria-label={`Modifier ${row.code}`} disabled={pending} onClick={() => { setError(""); setForm({ ancienCode: row.code, code: row.code, succ: row.succ, type: row.type, directeur: row.directeur, adresse: row.adresse, wilaya: row.wilaya }); }}>
                      <Pencil />
                    </Button>
                    <Button type="button" size="sm" variant="ghost" aria-label={row.archive ? `Rouvrir l'agence ${row.code}` : `Marquer l'agence ${row.code} comme fermée`} disabled={pending} onClick={() => archive(row, !row.archive)}>
                      {row.archive ? <RotateCcw /> : <Archive />}
                      {row.archive ? "Rouvrir" : "Agence fermée"}
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length ? <p className="p-4 text-sm text-muted-foreground">Aucune agence ne correspond.</p> : null}
      </div>
      <p className="text-xs text-muted-foreground">{visible.length} agence(s) affichée(s). Une agence fermée reste dans la liste (rien n&apos;est supprimé) et peut être rouverte ; si elle apparaît dans un fichier de production, elle est signalée comme absente du réseau actif.</p>
    </div>
  );
}
