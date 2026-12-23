"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileSignature, Save } from "lucide-react";
import { saveProviderFiscalAction, setAvoirRetenueStatusAction } from "@/app/actions/payment-request-actions";
import { Notice } from "@/components/common/notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { AvoirRetenueInfo } from "@/features/payment-requests/lib/avoir-retenue";

const STATUTS = [
  { value: "a_envoyer", label: "À envoyer au prestataire" },
  { value: "envoye", label: "Envoyé au prestataire" },
  { value: "signe", label: "Exemplaire signé reçu" },
] as const;

/**
 * Avoir créé automatiquement avec la retenue. L'impression reste bloquée tant que l'adresse, le RC et le NIF du prestataire
 * ne sont pas renseignés ; ils sont gardés pour ses prochains avoirs.
 */
export function AvoirRetenuePanel({ requestId, info, canEdit }: Readonly<{ requestId: string; info: AvoirRetenueInfo; canEdit: boolean }>): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [fiscal, setFiscal] = useState(info.fiscal);
  const [saved, setSaved] = useState(info);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const ready = saved.manquant.length === 0;

  function save(): void {
    startTransition(async () => {
      const result = await saveProviderFiscalAction({ id: requestId, ...fiscal });
      if (!result.success) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      if (result.data) setSaved(result.data);
      setMessage({ tone: "success", text: "Coordonnées enregistrées : elles serviront pour les prochains avoirs de ce prestataire." });
      router.refresh();
    });
  }

  function changeStatus(statut: "a_envoyer" | "envoye" | "signe"): void {
    startTransition(async () => {
      const result = await setAvoirRetenueStatusAction({ id: requestId, statut });
      if (!result.success) setMessage({ tone: "error", text: result.error });
      else {
        setSaved((current) => ({ ...current, avoir: { ...current.avoir, statut } }));
        router.refresh();
      }
    });
  }

  const input = (key: "adresse" | "tel" | "rc" | "nif" | "ai", label: string, required: boolean): React.JSX.Element => (
    <Field id={`av-${key}`} label={required ? `${label} (obligatoire)` : label}>
      <Input id={`av-${key}`} value={fiscal[key]} disabled={!canEdit} onChange={(event) => setFiscal((current) => ({ ...current, [key]: event.target.value }))} />
    </Field>
  );

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <p className="text-sm">
        <strong>Facture d&apos;avoir {saved.avoir.num} créée.</strong> C&apos;est le prestataire qui l&apos;établit : complétez ses coordonnées, imprimez le modèle et envoyez-le-lui pour signature.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">{input("adresse", "Adresse du prestataire", true)}</div>
        {input("rc", "N° de registre du commerce (RC)", true)}
        {input("nif", "NIF", true)}
        {input("tel", "Téléphone", false)}
        {input("ai", "Article d'imposition", false)}
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <Button type="button" variant="outline" onClick={save} disabled={pending}>
            <Save />
            Enregistrer les coordonnées
          </Button>
        ) : null}
        {ready ? (
          <Link href={`/imprimer/avoir-retenue?id=${requestId}`} target="_blank" className={buttonVariants({ variant: "default" })}>
            <FileSignature />
            Imprimer l&apos;avoir à envoyer au prestataire
          </Link>
        ) : (
          <Button type="button" disabled title={`À compléter : ${saved.manquant.join(", ")}`}>
            <FileSignature />
            Impression bloquée
          </Button>
        )}
        <NativeSelect aria-label="Suivi de l'avoir" value={saved.avoir.statut} disabled={!canEdit || pending} onChange={(event) => changeStatus(event.target.value as "a_envoyer" | "envoye" | "signe")} className="w-auto">
          {STATUTS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {!ready ? <p className="text-sm text-muted-foreground">À compléter avant l&apos;impression : {saved.manquant.join(", ")}. Enregistrez les coordonnées pour débloquer l&apos;impression.</p> : null}
    </div>
  );
}
