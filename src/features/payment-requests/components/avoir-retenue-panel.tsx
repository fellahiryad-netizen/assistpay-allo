"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileSignature, Plus, Save, X } from "lucide-react";
import { saveAvoirContenuAction, setAvoirRetenueStatusAction } from "@/app/actions/payment-request-actions";
import { Notice } from "@/components/common/notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { AvoirRetenueInfo } from "@/features/payment-requests/lib/avoir-retenue";
import { parseLooseAmount } from "@/utils/amounts";
import { formatDA } from "@/utils/format";

const STATUTS = [
  { value: "a_envoyer", label: "À envoyer au prestataire" },
  { value: "envoye", label: "Envoyé au prestataire" },
  { value: "signe", label: "Exemplaire signé reçu" },
] as const;

type Statut = (typeof STATUTS)[number]["value"];

const formOf = (info: AvoirRetenueInfo) => ({
  num: info.contenu.num,
  date: info.contenu.date,
  lieu: info.contenu.lieu,
  prestataire: info.contenu.prestataire,
  adresse: info.contenu.fiscal.adresse,
  tel: info.contenu.fiscal.tel,
  rc: info.contenu.fiscal.rc,
  nif: info.contenu.fiscal.nif,
  ai: info.contenu.fiscal.ai,
  lignes: info.contenu.lignes.map((line) => ({ dossier: line.dossier, facture: line.facture, date: line.date, montant: String(line.montant) })),
});

/**
 * Avoir créé automatiquement avec la retenue : modifiable en entier (numéro, date, prestataire, coordonnées, dossiers), avec l'historique
 * des versions et la réimpression. L'impression reste bloquée tant que l'adresse, le RC et le NIF du prestataire ne sont pas renseignés.
 */
export function AvoirRetenuePanel({ requestId, info, canEdit }: Readonly<{ requestId: string; info: AvoirRetenueInfo; canEdit: boolean }>): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState(formOf(info));
  const [saved, setSaved] = useState(info);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const ready = saved.manquant.length === 0;
  const total = form.lignes.reduce((sum, line) => sum + (Number.isFinite(parseLooseAmount(line.montant)) ? parseLooseAmount(line.montant) : 0), 0);

  function save(): void {
    const lignes = form.lignes.map((line) => ({ dossier: line.dossier, facture: line.facture, date: line.date, montant: parseLooseAmount(line.montant) }));
    if (lignes.some((line) => !Number.isFinite(line.montant) || line.montant <= 0)) {
      setMessage({ tone: "error", text: "Chaque ligne doit avoir un montant supérieur à zéro." });
      return;
    }
    startTransition(async () => {
      const result = await saveAvoirContenuAction({ id: requestId, num: form.num, date: form.date, lieu: form.lieu, prestataire: form.prestataire, adresse: form.adresse, tel: form.tel, rc: form.rc, nif: form.nif, ai: form.ai, lignes });
      if (!result.success) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      if (result.data) {
        setSaved(result.data);
        setForm(formOf(result.data));
      }
      setMessage({ tone: "success", text: "Avoir enregistré. La version précédente est gardée dans l'historique." });
      router.refresh();
    });
  }

  function changeStatus(statut: Statut): void {
    startTransition(async () => {
      const result = await setAvoirRetenueStatusAction({ id: requestId, statut });
      if (!result.success) setMessage({ tone: "error", text: result.error });
      else {
        setSaved((current) => ({ ...current, avoir: { ...current.avoir, statut } }));
        router.refresh();
      }
    });
  }

  const text = (key: "num" | "lieu" | "prestataire" | "adresse" | "tel" | "rc" | "nif" | "ai", label: string): React.JSX.Element => (
    <Field id={`av-${key}`} label={label}>
      <Input id={`av-${key}`} value={form[key]} disabled={!canEdit} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} />
    </Field>
  );

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <p className="text-sm">
        <strong>Facture d&apos;avoir {saved.contenu.num}.</strong> Créée avec la retenue : c&apos;est le prestataire qui l&apos;établit. Complétez ou corrigez ce qui doit l&apos;être, imprimez-la et envoyez-la-lui pour signature. Chaque modification garde la version précédente.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {text("num", "Numéro de l'avoir")}
        <Field id="av-date" label="Date de l'avoir">
          <Input id="av-date" type="date" value={form.date} disabled={!canEdit} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} />
        </Field>
        {text("lieu", "Lieu (« Fait à … »)")}
        <div className="sm:col-span-2">{text("prestataire", "Prestataire (émetteur)")}</div>
        <div className="sm:col-span-2">{text("adresse", "Adresse (obligatoire pour imprimer)")}</div>
        {text("rc", "N° de registre du commerce, RC (obligatoire pour imprimer)")}
        {text("nif", "NIF (obligatoire pour imprimer)")}
        {text("tel", "Téléphone")}
        {text("ai", "Article d'imposition")}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Dossiers de l&apos;avoir</p>
        {form.lignes.map((line, index) => (
          <div key={index} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_9rem_9rem_auto]">
            <Input aria-label="Dossier" placeholder="Dossier" value={line.dossier} disabled={!canEdit} onChange={(event) => setForm((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, dossier: event.target.value } : item)) }))} />
            <Input aria-label="Facture d'origine" placeholder="Facture d'origine" value={line.facture} disabled={!canEdit} onChange={(event) => setForm((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, facture: event.target.value } : item)) }))} />
            <Input aria-label="Date" type="date" value={line.date} disabled={!canEdit} onChange={(event) => setForm((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, date: event.target.value } : item)) }))} />
            <Input aria-label="Montant" placeholder="Montant (DA)" inputMode="decimal" value={line.montant} disabled={!canEdit} onChange={(event) => setForm((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, montant: event.target.value } : item)) }))} />
            {canEdit && form.lignes.length > 1 ? (
              <Button type="button" size="sm" variant="ghost" aria-label="Retirer ce dossier" onClick={() => setForm((current) => ({ ...current, lignes: current.lignes.filter((_, i) => i !== index) }))}>
                <X />
              </Button>
            ) : null}
          </div>
        ))}
        {canEdit ? (
          <div>
            <Button type="button" size="sm" variant="outline" onClick={() => setForm((current) => ({ ...current, lignes: [...current.lignes, { dossier: "", facture: "", date: "", montant: "" }] }))}>
              <Plus />
              Ajouter un dossier
            </Button>
          </div>
        ) : null}
        <p className="text-sm font-medium">Total de l&apos;avoir : {formatDA(total)}</p>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <Button type="button" variant="outline" onClick={save} disabled={pending}>
            <Save />
            Enregistrer l&apos;avoir
          </Button>
        ) : null}
        {ready ? (
          <Link href={`/imprimer/avoir-retenue?id=${requestId}`} target="_blank" className={buttonVariants({ variant: "default" })}>
            <FileSignature />
            Imprimer l&apos;avoir
          </Link>
        ) : (
          <Button type="button" disabled title={`À compléter : ${saved.manquant.join(", ")}`}>
            <FileSignature />
            Impression bloquée
          </Button>
        )}
        <NativeSelect aria-label="Suivi de l'avoir" value={saved.avoir.statut} disabled={!canEdit || pending} onChange={(event) => changeStatus(event.target.value as Statut)} className="w-auto">
          {STATUTS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {!ready ? <p className="text-sm text-muted-foreground">À compléter avant l&apos;impression : {saved.manquant.join(", ")}. Enregistrez l&apos;avoir pour débloquer l&apos;impression.</p> : null}
      {saved.avoir.historique.length > 0 ? (
        <div className="flex flex-col gap-1 border-t pt-2">
          <p className="text-sm font-medium">Historique ({saved.avoir.historique.length})</p>
          {saved.avoir.historique.map((version, index) => (
            <p key={`${version.le}-${index}`} className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
              <span>{version.le ? new Date(version.le).toLocaleString("fr-FR", { timeZone: "Africa/Algiers" }) : ""}</span>
              <span>{version.par}</span>
              <span>{version.action}</span>
              <Link href={`/imprimer/avoir-retenue?id=${requestId}&v=${index}`} target="_blank" className="underline">
                Imprimer cette version
              </Link>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
