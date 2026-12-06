"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Archive, Pencil, Plus, RotateCcw } from "lucide-react";
import { archiveCaatAgenceAction, saveCaatAgenceAction } from "@/app/actions/caat-reseau-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CAAT_SUCCS, type CaatSucc } from "@/features/caat/data/reseau";
import type { CaatAgenceRow } from "@/features/caat/lib/merge";
import { cn } from "@/utils/cn";

interface Form {
  ancienCode: string;
  ancienneSucc: string;
  code: string;
  succ: string;
  type: "AG" | "AGA";
  nom: string;
  email: string;
}

const EMPTY: Form = { ancienCode: "", ancienneSucc: "", code: "", succ: "", type: "AG", nom: "", email: "" };
const isSucc = (value: string): value is CaatSucc => (CAAT_SUCCS as readonly string[]).includes(value);
const ORIGINE: Record<CaatAgenceRow["origine"], string> = { fichier: "Fichier CAAT", ajout: "Ajoutée", modifiee: "Modifiée" };

/** Réseau CAAT : recherche, filtre par succursale, ajout, modification et archivage des agences. */
export function CaatReseauTable({ rows, canEdit }: Readonly<{ rows: CaatAgenceRow[]; canEdit: boolean }>): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [succ, setSucc] = useState("");
  const [showArchived, setShowArchived] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => (showArchived || !row.archive) && (!succ || row.succ === succ) && (!needle || `${row.code} ${row.nom} ${row.email}`.toLowerCase().includes(needle)));
  }, [rows, search, succ, showArchived]);
  const counts = useMemo(() => CAAT_SUCCS.map((key) => [key, rows.filter((row) => row.succ === key && !row.archive).length] as const), [rows]);

  function submit(): void {
    if (!form) return;
    setError("");
    startTransition(async () => {
      const result = await saveCaatAgenceAction({ ...form, succ: isSucc(form.succ) ? form.succ : (undefined as never) });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setForm(null);
      router.refresh();
    });
  }

  function archive(row: CaatAgenceRow, value: boolean): void {
    setError("");
    startTransition(async () => {
      const result = await archiveCaatAgenceAction({ code: row.code, succ: row.succ, archive: value });
      if (!result.success) setError(result.error);
      else router.refresh();
    });
  }

  const set = (key: keyof Form, value: string): void => setForm((current) => (current ? { ...current, [key]: key === "type" ? (value === "AGA" ? "AGA" : "AG") : value } : current));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 text-sm">
        {counts.map(([key, count]) => (
          <button key={key} type="button" aria-pressed={succ === key} onClick={() => setSucc(succ === key ? "" : key)} className={cn("rounded-full border bg-card px-3 py-1", succ === key && "bg-primary text-primary-foreground")}>
            {key} · {count}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field id="caat-search" label="Rechercher (code, nom, e-mail)">
          <Input id="caat-search" value={search} onChange={(event) => setSearch(event.target.value)} className="w-64" />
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
          <Field id="caat-code" label="Code">
            <Input id="caat-code" value={form.code} onChange={(event) => set("code", event.target.value)} />
          </Field>
          <Field id="caat-succ" label="Succursale">
            <NativeSelect id="caat-succ" value={form.succ} onChange={(event) => set("succ", event.target.value)}>
              <option value="">Choisir…</option>
              {CAAT_SUCCS.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="caat-type" label="Type">
            <NativeSelect id="caat-type" value={form.type} onChange={(event) => set("type", event.target.value)}>
              <option value="AG">Agence directe</option>
              <option value="AGA">Agent général agréé</option>
            </NativeSelect>
          </Field>
          <Field id="caat-nom" label="Nom de l'agence">
            <Input id="caat-nom" value={form.nom} onChange={(event) => set("nom", event.target.value)} />
          </Field>
          <Field id="caat-email" label="Adresse e-mail (facultatif)">
            <Input id="caat-email" type="email" value={form.email} onChange={(event) => set("email", event.target.value)} />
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
              <th className="p-2 font-medium">Agence</th>
              <th className="p-2 font-medium">Succursale</th>
              <th className="p-2 font-medium">Type</th>
              <th className="p-2 font-medium">E-mail</th>
              <th className="p-2 font-medium">Origine</th>
              {canEdit ? <th className="p-2 text-right font-medium">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={`${row.succ}|${row.code}`} className={cn("border-t", row.archive && "text-muted-foreground line-through")}>
                <td className="p-2 font-medium tabular-nums">{row.code}</td>
                <td className="p-2">
                  {row.nom}
                  {row.deduit && row.origine === "fichier" ? <span className="ml-1 text-xs text-muted-foreground" title="Nom absent du fichier : déduit de l'adresse e-mail">(déduit)</span> : null}
                </td>
                <td className="p-2">{row.succ}</td>
                <td className="p-2">{row.type === "AGA" ? "Agent agréé" : "Agence directe"}</td>
                <td className="p-2">{row.email || "—"}</td>
                <td className="p-2" title={row.majPar ? `${row.majPar} · ${row.majLe.slice(0, 10)}` : undefined}>
                  {ORIGINE[row.origine]}
                  {row.archive ? " · fermée" : ""}
                </td>
                {canEdit ? (
                  <td className="p-2 text-right">
                    <Button type="button" size="sm" variant="ghost" aria-label={`Modifier ${row.nom}`} disabled={pending} onClick={() => { setError(""); setForm({ ancienCode: row.code, ancienneSucc: row.succ, code: row.code, succ: row.succ, type: row.type, nom: row.nom, email: row.email }); }}>
                      <Pencil />
                    </Button>
                    <Button type="button" size="sm" variant="ghost" aria-label={row.archive ? `Rouvrir l'agence ${row.nom}` : `Marquer l'agence ${row.nom} comme fermée`} disabled={pending} onClick={() => archive(row, !row.archive)}>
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
      <p className="text-xs text-muted-foreground">{visible.length} agence(s) affichée(s). Une agence fermée reste dans la liste (rien n&apos;est supprimé) et peut être rouverte ; les identifiants et mots de passe du fichier d&apos;origine n&apos;ont pas été repris.</p>
    </div>
  );
}
