"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { archivePlatformAccountAction, savePlatformAccountAction } from "@/app/actions/platform-access-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { platformAccountSchema, type PlatformAccountInput } from "@/features/platform-access/schemas";
import { CATEGORIES, CATEGORIE_LABELS, type Categorie, type PlatformAccountItem, type Plateforme } from "@/features/platform-access/types";
import { withBasePath } from "@/lib/base-path";

/** Propriétés de l'écran des accès. */
export interface PlatformAccessAppProps {
  plateforme: Plateforme;
  accounts: PlatformAccountItem[];
}

const blank = (plateforme: Plateforme, succursale: string): PlatformAccountInput => ({ plateforme, succursale, categorie: "AGENCE", code: "", nom: "", identifiant: "", motDePasse: "", note: "" });

/** Accès CALL360 d'une compagnie : liste par succursale, recherche, ajout et modification d'une agence. */
export function PlatformAccessApp({ plateforme, accounts }: Readonly<PlatformAccessAppProps>): React.JSX.Element {
  const [search, setSearch] = useState("");
  const [succursale, setSuccursale] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [target, setTarget] = useState<PlatformAccountItem | "new" | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const succursales = useMemo(() => [...new Set(accounts.map((account) => account.succursale))].sort((a, b) => a.localeCompare(b, "fr")), [accounts]);
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return accounts.filter((account) => (showArchived || !account.archive) && (!succursale || account.succursale === succursale) && (!needle || [account.code, account.nom, account.identifiant, account.succursale].some((part) => part.toLowerCase().includes(needle))));
  }, [accounts, search, succursale, showArchived]);
  const groups = useMemo(() => {
    const map = new Map<string, PlatformAccountItem[]>();
    for (const account of shown) map.set(account.succursale, [...(map.get(account.succursale) ?? []), account]);
    return [...map.entries()];
  }, [shown]);

  function toggle(id: string): void {
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copy(value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copié dans le presse-papiers.");
    } catch {
      setFailure("La copie n'a pas fonctionné : affichez la valeur et recopiez-la.");
    }
  }

  function archive(account: PlatformAccountItem): void {
    setFailure(null);
    startTransition(async () => {
      const result = await archivePlatformAccountAction({ id: account.id, archive: !account.archive });
      if (result.success) setMessage(account.archive ? "Fiche remise en service." : "Fiche archivée (elle reste consultable avec « Voir les archivées »).");
      else setFailure(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field id="ap-search" label="Rechercher" className="w-64">
          <Input id="ap-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Code, agence, identifiant" autoComplete="off" />
        </Field>
        <Field id="ap-succ" label="Succursale" className="w-56">
          <NativeSelect id="ap-succ" value={succursale} onChange={(event) => setSuccursale(event.target.value)}>
            <option value="">Toutes</option>
            {succursales.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </NativeSelect>
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
          Voir les archivées
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={withBasePath(`/api/acces-plateforme/export?pf=${plateforme}`)}>Extraire {plateforme} en Excel</a>
          </Button>
          <Button asChild variant="outline">
            <a href={withBasePath("/api/acces-plateforme/export?pf=ALL")}>Extraire CAAR + CAAT</a>
          </Button>
          <Button type="button" onClick={() => setTarget("new")}>
            Ajouter une agence
          </Button>
        </div>
      </div>
      {message ? <Notice tone="success">{message}</Notice> : null}
      {failure ? <Notice tone="error">{failure}</Notice> : null}
      {groups.length === 0 ? <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">Aucun accès à afficher.</p> : null}
      {groups.map(([name, rows]) => (
        <section key={name} className="overflow-x-auto rounded-md border">
          <h2 className="border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
            {name || "Sans succursale"} <span className="font-normal text-muted-foreground">({rows.length})</span>
          </h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Agence</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Identifiant</th>
                <th className="px-3 py-2">Mot de passe</th>
                <th className="px-3 py-2">Remarque</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((account) => (
                <tr key={account.id} className={account.archive ? "border-b opacity-50" : "border-b"}>
                  <td className="px-3 py-1.5 tabular-nums">{account.code}</td>
                  <td className="px-3 py-1.5">{account.nom}</td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">{CATEGORIE_LABELS[account.categorie]}</td>
                  <td className="px-3 py-1.5">
                    {account.identifiant ? (
                      <button type="button" className="text-left hover:underline" title="Copier l'identifiant" onClick={() => void copy(account.identifiant)}>
                        {account.identifiant}
                      </button>
                    ) : null}
                  </td>
                  <td className="px-3 py-1.5 font-mono">
                    {account.motDePasse ? (
                      <span className="inline-flex items-center gap-2">
                        <span>{revealed.has(account.id) ? account.motDePasse : "••••••••"}</span>
                        <button type="button" className="font-sans text-xs text-primary hover:underline" onClick={() => toggle(account.id)}>
                          {revealed.has(account.id) ? "Masquer" : "Afficher"}
                        </button>
                        <button type="button" className="font-sans text-xs text-primary hover:underline" onClick={() => void copy(account.motDePasse)}>
                          Copier
                        </button>
                      </span>
                    ) : (
                      <span className="font-sans text-xs text-muted-foreground">non renseigné</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">{account.note}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right">
                    <Button type="button" size="sm" variant="outline" onClick={() => setTarget(account)}>
                      Modifier
                    </Button>{" "}
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => archive(account)}>
                      {account.archive ? "Remettre" : "Archiver"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <AccountDialog target={target} plateforme={plateforme} defaultSuccursale={succursale} succursales={succursales} onClose={() => setTarget(null)} onSaved={setMessage} />
    </div>
  );
}

interface DialogProps {
  target: PlatformAccountItem | "new" | null;
  plateforme: Plateforme;
  defaultSuccursale: string;
  succursales: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

function AccountDialog(props: Readonly<DialogProps>): React.JSX.Element {
  return (
    <Dialog open={props.target !== null} onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <DialogContent>{props.target !== null ? <AccountForm key={props.target === "new" ? "new" : props.target.id} {...props} target={props.target} /> : null}</DialogContent>
    </Dialog>
  );
}

function AccountForm({ target, plateforme, defaultSuccursale, succursales, onClose, onSaved }: Readonly<Omit<DialogProps, "target"> & { target: PlatformAccountItem | "new" }>): React.JSX.Element {
  const editing = target === "new" ? null : target;
  const [values, setValues] = useState<PlatformAccountInput>(editing ? { id: editing.id, plateforme: editing.plateforme, succursale: editing.succursale, categorie: editing.categorie, code: editing.code, nom: editing.nom, identifiant: editing.identifiant, motDePasse: editing.motDePasse, note: editing.note } : blank(plateforme, defaultSuccursale));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (name: keyof PlatformAccountInput, value: string): void => setValues((current) => ({ ...current, [name]: value }));

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setFailure(null);
    const parsed = platformAccountSchema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "")] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = await savePlatformAccountAction(values);
      if (result.success) {
        onSaved(editing ? `La fiche « ${parsed.data.nom} » est modifiée.` : `L'agence « ${parsed.data.nom} » est ajoutée.`);
        onClose();
      } else setFailure(result.error);
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? "Modifier l'accès" : "Ajouter une agence"}</DialogTitle>
        <DialogDescription>Compte CALL360 {values.plateforme}. Chaque ajout ou changement est écrit dans le journal (sans le mot de passe).</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="pa-succ" label="Succursale" error={errors.succursale}>
          <Input id="pa-succ" list="pa-succ-list" value={values.succursale} disabled={pending} onChange={(event) => set("succursale", event.target.value)} placeholder="ALGER I" autoComplete="off" />
          <datalist id="pa-succ-list">
            {succursales.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </Field>
        <Field id="pa-cat" label="Type de compte" error={errors.categorie}>
          <NativeSelect id="pa-cat" value={values.categorie} disabled={pending} onChange={(event) => set("categorie", event.target.value as Categorie)}>
            {CATEGORIES.map((key) => (
              <option key={key} value={key}>
                {CATEGORIE_LABELS[key]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="pa-code" label="Code agence" error={errors.code}>
          <Input id="pa-code" value={values.code} disabled={pending} onChange={(event) => set("code", event.target.value)} autoComplete="off" />
        </Field>
        <Field id="pa-nom" label="Nom de l'agence" error={errors.nom}>
          <Input id="pa-nom" value={values.nom} disabled={pending} onChange={(event) => set("nom", event.target.value)} autoComplete="off" />
        </Field>
        <Field id="pa-id" label="Identifiant (e-mail)" error={errors.identifiant}>
          <Input id="pa-id" value={values.identifiant} disabled={pending} onChange={(event) => set("identifiant", event.target.value)} autoComplete="off" />
        </Field>
        <Field id="pa-mdp" label="Mot de passe" error={errors.motDePasse}>
          <Input id="pa-mdp" value={values.motDePasse} disabled={pending} onChange={(event) => set("motDePasse", event.target.value)} autoComplete="off" />
        </Field>
        <Field id="pa-note" label="Remarque" error={errors.note} className="sm:col-span-2">
          <Input id="pa-note" value={values.note} disabled={pending} onChange={(event) => set("note", event.target.value)} autoComplete="off" />
        </Field>
        {failure ? (
          <Notice tone="error" className="sm:col-span-2">
            {failure}
          </Notice>
        ) : null}
        <DialogFooter className="sm:col-span-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Annuler
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
