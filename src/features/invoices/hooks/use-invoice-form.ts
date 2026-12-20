"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { createInvoiceAction, updateInvoiceAction } from "@/app/actions/invoice-actions";
import { suggestActivity, type Activity } from "@/features/invoices/lib/activity";
import { bdgSplitAmounts, dossiersFromFrais } from "@/features/invoices/lib/bdg-split";
import { telecomInputProblem } from "@/features/telecom/lib/telecom";
import { invoiceInputSchema } from "@/features/invoices/schemas";
import type { InvoiceDTO, InvoiceStatusKey, PaymentModeKey, SensKey } from "@/features/invoices/types";

/** Valeurs du formulaire (tout en texte, comme les champs HTML). */
export interface InvoiceFormValues {
  sens: SensKey | "";
  status: InvoiceStatusKey;
  categorie: string;
  tiers: string;
  numero: string;
  libelle: string;
  montant: string;
  dateFacture: string;
  dateOperation: string;
  mode: PaymentModeKey | "";
  cheque: string;
  banque: string;
  nature: string;
  succursale: string;
  periode: string;
  /** Facture BDG scindée : débours TTC (texte) et nombre de dossiers ; vides pour les autres factures. */
  debours: string;
  dossiers: string;
  /** Activité (facture fournisseur) ; vide tant qu'elle n'est pas choisie ni suggérée. */
  activite: Activity | "";
  /** Facture d'opérateur télécom : premier mois, dernier mois (« AAAA-MM ») et type de ligne (Algérie Télécom). */
  telecomDebut: string;
  telecomFin: string;
  telecomLigne: string;
}

/** Erreurs par champ. */
export type InvoiceFormErrors = Partial<Record<keyof InvoiceFormValues | "form", string>>;

/** État et actions exposés au formulaire. */
export interface UseInvoiceForm {
  values: InvoiceFormValues;
  errors: InvoiceFormErrors;
  pending: boolean;
  setValue: <K extends keyof InvoiceFormValues>(key: K, value: InvoiceFormValues[K]) => void;
  submit: () => void;
}

/** Valeurs initiales : facture existante, ou formulaire vide pour le sens demandé. */
export function initialInvoiceValues(invoice: InvoiceDTO | null, sens: SensKey | null, today: string): InvoiceFormValues {
  if (!invoice) {
    return {
      sens: sens ?? "",
      status: "EN_ATTENTE",
      categorie: "",
      tiers: "",
      numero: "",
      libelle: "",
      montant: "",
      dateFacture: today,
      dateOperation: "",
      mode: "",
      cheque: "",
      banque: "",
      nature: "",
      succursale: "",
      periode: "",
      debours: "",
      dossiers: "",
      activite: "",
      telecomDebut: "",
      telecomFin: "",
      telecomLigne: "",
    };
  }
  return {
    sens: invoice.sens,
    status: invoice.status,
    categorie: invoice.categorie,
    tiers: invoice.tiers,
    numero: invoice.numero,
    libelle: invoice.libelle,
    montant: String(invoice.montant),
    dateFacture: invoice.dateFacture ?? "",
    dateOperation: invoice.dateOperation ?? "",
    mode: invoice.mode ?? "",
    cheque: invoice.cheque,
    banque: invoice.banque,
    nature: invoice.nature,
    succursale: invoice.succursale,
    periode: invoice.periode,
    debours: invoice.debours !== null || invoice.frais !== null ? String(invoice.debours ?? 0) : "",
    dossiers: invoice.debours !== null || invoice.frais !== null ? String(dossiersFromFrais(invoice.frais ?? 0) ?? "") : "",
    activite: invoice.activite ?? "",
    telecomDebut: invoice.telecom?.periode ?? "",
    telecomFin: invoice.telecom?.periodeFin ?? "",
    telecomLigne: invoice.telecom?.ligne ?? "",
  };
}

/** Champ du formulaire à signaler pour une erreur de saisie télécom. */
function telecomField(problem: string): "telecomDebut" | "telecomFin" | "telecomLigne" {
  if (problem.includes("type de ligne")) return "telecomLigne";
  if (problem.startsWith("Dernier") || problem.startsWith("Le dernier")) return "telecomFin";
  return "telecomDebut";
}

/**
 * Logique du formulaire de facture : validation Zod côté navigateur (messages par champ),
 * puis enregistrement par server action et retour sur la fiche.
 */
export function useInvoiceForm(initial: InvoiceFormValues, invoiceId: string | null, activityChosen = false, split = false): UseInvoiceForm {
  const router = useRouter();
  const [values, setValues] = useState<InvoiceFormValues>(initial);
  const [errors, setErrors] = useState<InvoiceFormErrors>({});
  const [pending, startTransition] = useTransition();
  // Tant que l'utilisateur n'a pas choisi lui-même l'activité, elle suit la catégorie saisie.
  const activityTouched = useRef(activityChosen);

  function setValue<K extends keyof InvoiceFormValues>(key: K, value: InvoiceFormValues[K]): void {
    if (key === "activite") activityTouched.current = true;
    setValues((current) => {
      const next = { ...current, [key]: value } as InvoiceFormValues;
      if (key === "categorie" && !activityTouched.current) next.activite = suggestActivity(String(value)) ?? "";
      return next;
    });
    setErrors((current) => ({ ...current, [key]: undefined, form: undefined }));
  }

  function submit(): void {
    const number = (text: string): number => Number(text.replace(/\s/g, "").replace(",", ".")) || 0;
    const amounts = split ? bdgSplitAmounts(number(values.debours), Math.round(number(values.dossiers))) : null;
    const payload = { ...values, montant: amounts ? String(amounts.total) : values.montant.replace(/\s/g, "").replace(",", "."), debours: amounts ? number(values.debours) : undefined, dossiers: amounts ? number(values.dossiers) : undefined, activite: values.sens === "DEBIT" && values.activite ? values.activite : undefined };
    const telecom = values.telecomDebut ? { periode: values.telecomDebut, periodeFin: values.telecomFin, ligne: values.telecomLigne } : null;
    const telecomProblem = values.sens === "DEBIT" ? telecomInputProblem(values.tiers, telecom, invoiceId === null) : null;
    if (telecomProblem) {
      const next: InvoiceFormErrors = {};
      next[telecomField(telecomProblem)] = telecomProblem;
      setErrors(next);
      return;
    }
    const parsed = invoiceInputSchema.safeParse({ ...payload, telecom });
    if (!parsed.success) {
      const next: InvoiceFormErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && key in values && !next[key as keyof InvoiceFormValues]) {
          next[key as keyof InvoiceFormValues] = issue.message;
        }
      }
      setErrors(next);
      return;
    }
    startTransition(async () => {
      const result = invoiceId ? await updateInvoiceAction(invoiceId, parsed.data) : await createInvoiceAction(parsed.data);
      if (!result.success) {
        setErrors({ form: result.error });
        return;
      }
      router.push(result.data.origine === "rh" ? "/rh" : `/factures/${result.data.id}`);
      router.refresh();
    });
  }

  return { values, errors, pending, setValue, submit };
}
