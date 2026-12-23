"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, FileSignature, Link2, Plus, Printer, Save, Trash2, X } from "lucide-react";
import { addRefundCompanyAction } from "@/app/actions/refund-actions";
import { deleteRequestAction, linkRequestAction, updateRequestAction } from "@/app/actions/payment-request-actions";
import { Notice } from "@/components/common/notice";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DpSheet } from "@/features/payment-requests/components/dp-sheet";
import { InvoicePickerDialog } from "@/features/payment-requests/components/invoice-picker-dialog";
import { grossAmount, netAmount, retenueTotal } from "@/features/payment-requests/lib/retenue";
import { dpUpdateSchema } from "@/features/payment-requests/schemas";
import { DP_PRODUCTS, type DpMode, type DpProduct, type PaymentRequestDTO } from "@/features/payment-requests/types";
import { DIRECTION_GENERALE, EMPLOYEES_COMPANY, REFUND_NATURE, refundNature, type RefundCompany } from "@/features/refunds/lib/refunds";
import { AT_LINES, natureWithMonths, operatorOf } from "@/features/telecom/lib/telecom";
import { parseLooseAmount } from "@/utils/amounts";
import { formatDA } from "@/utils/format";

/** Propriétés de l'éditeur de demande. */
export interface DpEditorProps {
  request: PaymentRequestDTO;
  canEdit: boolean;
  isAdmin: boolean;
  /** Compagnies d'assurance proposées pour un remboursement. */
  companies: RefundCompany[];
}

function isProduct(value: string): value is DpProduct {
  return (DP_PRODUCTS as readonly string[]).includes(value);
}

/** Vérification, modification, validation et impression d'une demande de paiement (aperçu en direct). */
export function DpEditor({ request, canEdit, isAdmin, companies: initialCompanies }: Readonly<DpEditorProps>): React.JSX.Element {
  const router = useRouter();
  const [values, setValues] = useState({
    date: request.date ?? "",
    beneficiaire: request.beneficiaire,
    adresse: request.adresse,
    // Avec une retenue, le champ montre le brut ; le net à payer (montant de la demande) est calculé.
    montant: String(grossAmount(request.montant, request.retenue)),
    nature: request.nature,
    mode: (request.mode === "CHEQUE" ? "CHEQUE" : "VIRMT") as DpMode,
    produit: (isProduct(request.produit) ? request.produit : "Autre") as DpProduct,
    pieces: request.pieces.join("\n"),
  });
  const [refund, setRefund] = useState<{ on: boolean; compagnie: string; succursale: string; agence: string }>({
    on: Boolean(request.remboursement) || request.remboursementIncomplet,
    compagnie: request.remboursement?.compagnie ?? "",
    succursale: request.remboursement?.succursale ?? "",
    agence: request.remboursement?.agence ?? "",
  });
  const [retenue, setRetenue] = useState<{ on: boolean; lignes: Array<{ dossier: string; facture: string; date: string; montant: string }>; motif: string }>({
    on: Boolean(request.retenue),
    lignes: request.retenue?.lignes.map((line) => ({ dossier: line.dossier, facture: line.facture, date: line.date, montant: String(line.montant) })) ?? [{ dossier: "", facture: "", date: "", montant: "" }],
    motif: request.retenue?.motif ?? "",
  });
  const [telecom, setTelecom] = useState({ periode: request.telecom?.periode ?? "", periodeFin: request.telecom?.periodeFin ?? "", ligne: request.telecom?.ligne ?? "" });
  const operator = operatorOf(values.beneficiaire);
  const [companies, setCompanies] = useState(initialCompanies);
  const [newCompany, setNewCompany] = useState<{ open: boolean; nom: string; succursales: string }>({ open: false, nom: "", succursales: "" });
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [picker, setPicker] = useState(false);
  const chosen = companies.find((company) => company.nom === refund.compagnie);
  const [pending, startTransition] = useTransition();
  const gross = parseLooseAmount(values.montant);
  const retenueLines = retenue.on ? retenue.lignes.map((line) => ({ ...line, montant: parseLooseAmount(line.montant) })) : [];
  const deduction = retenueTotal(retenueLines.filter((line) => Number.isFinite(line.montant)));
  // `amount` = montant net à payer (celui de la demande) ; sans retenue, c'est le montant saisi.
  const amount = retenue.on && Number.isFinite(gross) ? netAmount(gross, retenueLines.filter((line) => Number.isFinite(line.montant))) : gross;

  function save(validate: boolean): void {
    const parsed = dpUpdateSchema.safeParse({
      id: request.id,
      ...values,
      montant: Number.isFinite(amount) ? amount : values.montant,
      pieces: values.pieces.split("\n").map((line) => line.trim()).filter(Boolean),
      validate,
      telecom: operator ? telecom : null,
      retenue: retenue.on ? { lignes: retenueLines.map((line) => ({ dossier: line.dossier, facture: line.facture, date: line.date, montant: Number.isFinite(line.montant) ? line.montant : 0 })), motif: retenue.motif } : null,
      remboursement: refund.on ? { compagnie: refund.compagnie, succursale: refund.succursale, agence: refund.agence } : null,
    });
    if (!parsed.success) {
      setMessage({ tone: "error", text: parsed.error.issues[0]?.message ?? "Formulaire incomplet." });
      return;
    }
    if (operator === "Algérie Télécom" && !AT_LINES.some((name) => name === telecom.ligne)) {
      setMessage({ tone: "error", text: "Algérie Télécom : choisissez le type de ligne (voix IP ou ligne fixe)." });
      return;
    }
    if (operator && !telecom.periode) {
      setMessage({ tone: "error", text: `Facture ${operator} : indiquez les mois payés avant d'enregistrer ou de valider.` });
      return;
    }
    if (retenue.on && deduction >= gross) {
      setMessage({ tone: "error", text: "La retenue doit rester inférieure au montant brut." });
      return;
    }
    startTransition(async () => {
      const result = await updateRequestAction(parsed.data);
      setMessage(result.success ? { tone: "success", text: validate ? `Demande ${request.ref} validée.` : `Demande ${request.ref} enregistrée.` } : { tone: "error", text: result.error });
    });
  }

  function addCompany(): void {
    startTransition(async () => {
      const result = await addRefundCompanyAction({ nom: newCompany.nom, succursales: newCompany.succursales.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean) });
      if (!result.success) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      setCompanies(result.data);
      const added = newCompany.nom.replace(/\s+/g, " ").trim().toUpperCase();
      setRefund((current) => ({ ...current, compagnie: added, succursale: "" }));
      setNewCompany({ open: false, nom: "", succursales: "" });
      setMessage({ tone: "success", text: `Compagnie ${added} ajoutée : elle est maintenant proposée dans toutes les demandes.` });
    });
  }

  function remove(): void {
    if (!window.confirm(`Supprimer définitivement la demande ${request.ref} ?`)) return;
    startTransition(async () => {
      const result = await deleteRequestAction(request.id);
      if (result.success) router.push("/demandes");
      else setMessage({ tone: "error", text: result.error });
    });
  }

  const field = (key: "beneficiaire" | "adresse" | "nature" | "montant" | "date", label: string, type = "text"): React.JSX.Element => (
    <Field id={`dp-${key}`} label={label}>
      <Input id={`dp-${key}`} type={type} value={values[key]} disabled={!canEdit || (key === "date" && Boolean(request.date))} title={key === "date" && request.date ? "La date d'établissement d'origine ne se modifie pas." : undefined} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
    </Field>
  );

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      <Card>
        <CardContent className="flex flex-col gap-3 pt-4 sm:pt-5">
          {request.remboursementIncomplet ? (
            <Notice tone="error">
              <strong>Remboursement incomplet.</strong> Choisissez la compagnie d&apos;assurance{" "}
              {refund.compagnie === "CAAT" || refund.compagnie === "CAAR" ? ", la succursale " : ""}et l&apos;agence, puis enregistrez.
            </Notice>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {request.status === "a_valider" ? <Badge variant="warning">Nouvelle, à valider</Badge> : <Badge variant="success">Émise</Badge>}
            <Badge variant={request.payment.state === "payee" ? "success" : request.payment.state === "non_reliee" ? "muted" : "warning"}>{request.payment.label}</Badge>
            {request.transferSent ? <Badge variant="accent">Virement envoyé</Badge> : null}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field("date", "Date", "date")}
            {field("montant", retenue.on ? "Montant brut (DA)" : "Montant (DA)")}
            <div className="sm:col-span-2">{field("beneficiaire", "Bénéficiaire (nom et prénom ou raison sociale)")}</div>
            {operator ? (
              <div className="rounded-md border border-warning/50 bg-warning/10 p-3 sm:col-span-2">
                <p className="text-sm font-semibold">Facture {operator} : précisez les mois payés (obligatoire)</p>
                <p className="mb-2 text-xs text-muted-foreground">Un mois : remplissez seulement le premier. Bimestre ou plusieurs mois payés ensemble : remplissez aussi le dernier mois.</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field id="dp-tel-debut" label="Premier mois payé">
                    <Input id="dp-tel-debut" type="month" value={telecom.periode} disabled={!canEdit} onChange={(event) => setTelecom((current) => ({ ...current, periode: event.target.value }))} />
                  </Field>
                  <Field id="dp-tel-fin" label="Dernier mois (si plusieurs)">
                    <Input id="dp-tel-fin" type="month" value={telecom.periodeFin} min={telecom.periode} disabled={!canEdit} onChange={(event) => setTelecom((current) => ({ ...current, periodeFin: event.target.value }))} />
                  </Field>
                  <Field id="dp-tel-ligne" label={operator === "Algérie Télécom" ? "Type de ligne (obligatoire)" : "Ligne, contrat ou agence"}>
                    {operator === "Algérie Télécom" ? (
                      <NativeSelect id="dp-tel-ligne" value={telecom.ligne} disabled={!canEdit} onChange={(event) => setTelecom((current) => ({ ...current, ligne: event.target.value }))}>
                        <option value="">Choisir…</option>
                        {AT_LINES.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </NativeSelect>
                    ) : (
                      <Input id="dp-tel-ligne" value={telecom.ligne} maxLength={120} disabled={!canEdit} onChange={(event) => setTelecom((current) => ({ ...current, ligne: event.target.value }))} />
                    )}
                  </Field>
                </div>
              </div>
            ) : null}
            <div className="sm:col-span-2">{field("adresse", "Adresse")}</div>
            <Field id="dp-nature-type" label="Nature de la dépense" className="sm:col-span-2">
              <NativeSelect
                id="dp-nature-type"
                value={refund.on ? "remboursement" : "libre"}
                disabled={!canEdit}
                onChange={(event) => {
                  const on = event.target.value === "remboursement";
                  setRefund((current) => ({ ...current, on }));
                  if (on) setValues((current) => ({ ...current, produit: "Autre" }));
                }}
              >
                <option value="libre">Autre nature (texte libre)</option>
                <option value="remboursement">{REFUND_NATURE} client</option>
              </NativeSelect>
            </Field>
            {refund.on ? (
              <>
                <Field id="dp-compagnie" label="Compagnie d'assurance">
                  <NativeSelect id="dp-compagnie" value={refund.compagnie} disabled={!canEdit} onChange={(event) => setRefund((current) => ({ ...current, on: true, compagnie: event.target.value, succursale: "" }))}>
                    <option value="">Choisir…</option>
                    {companies.map((company) => (
                      <option key={company.nom} value={company.nom}>
                        {company.nom}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                {chosen && chosen.succursales.length > 0 ? (
                  <Field id="dp-succursale" label={`Succursale ${chosen.nom}`}>
                    <NativeSelect id="dp-succursale" value={refund.succursale} disabled={!canEdit} onChange={(event) => setRefund((current) => ({ ...current, succursale: event.target.value }))}>
                      <option value="">Choisir…</option>
                      {chosen.succursales.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                ) : chosen && chosen.nom !== EMPLOYEES_COMPANY ? (
                  <Field id="dp-succursale" label={`Succursale ${chosen.nom}`}>
                    <Input id="dp-succursale" value={DIRECTION_GENERALE} readOnly disabled />
                  </Field>
                ) : null}
                {chosen && chosen.nom !== EMPLOYEES_COMPANY ? (
                  <Field id="dp-agence" label={chosen.succursales.length > 0 ? "Agence (obligatoire)" : "Agence (facultatif)"}>
                    <Input id="dp-agence" value={refund.agence} disabled={!canEdit} onChange={(event) => setRefund((current) => ({ ...current, agence: event.target.value }))} />
                  </Field>
                ) : null}
                {isAdmin && canEdit ? (
                  <div className="sm:col-span-2">
                    {newCompany.open ? (
                      <div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
                        <Field id="dp-new-company" label="Nouvelle compagnie">
                          <Input id="dp-new-company" value={newCompany.nom} onChange={(event) => setNewCompany((current) => ({ ...current, nom: event.target.value }))} />
                        </Field>
                        <Field id="dp-new-branches" label="Succursales (facultatif, séparées par des virgules)">
                          <Input id="dp-new-branches" value={newCompany.succursales} onChange={(event) => setNewCompany((current) => ({ ...current, succursales: event.target.value }))} />
                        </Field>
                        <Button type="button" size="sm" onClick={addCompany} disabled={pending || !newCompany.nom.trim()}>
                          Ajouter
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setNewCompany({ open: false, nom: "", succursales: "" })}>
                          Annuler
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" size="sm" variant="outline" onClick={() => setNewCompany((current) => ({ ...current, open: true }))}>
                        + Ajouter une compagnie d&apos;assurance
                      </Button>
                    )}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="sm:col-span-2">{field("nature", "Précisez la nature de la dépense")}</div>
            )}
            <Field id="dp-mode" label="Type de règlement">
              <NativeSelect id="dp-mode" value={values.mode} disabled={!canEdit} onChange={(event) => setValues((current) => ({ ...current, mode: event.target.value === "CHEQUE" ? "CHEQUE" : "VIRMT" }))}>
                <option value="VIRMT">Virement</option>
                <option value="CHEQUE">Chèque</option>
              </NativeSelect>
            </Field>
            <Field id="dp-produit" label="Type de prestataire (classement pour les virements)" hint="Assistance routière, BDG ou Autre (remboursements, achats, développement IT…). Cette demande apparaîtra dans l'onglet correspondant de l'état des virements.">
              <NativeSelect
                id="dp-produit"
                value={values.produit}
                disabled={!canEdit}
                onChange={(event) => isProduct(event.target.value) && setValues((current) => ({ ...current, produit: event.target.value as DpProduct }))}
              >
                {DP_PRODUCTS.map((product) => (
                  <option key={product} value={product}>
                    {product}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="sm:col-span-2 rounded-md border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={retenue.on}
                  disabled={!canEdit}
                  onChange={(event) => setRetenue((current) => ({ ...current, on: event.target.checked }))}
                />
                Retenue : montant versé en trop à ce prestataire (dossiers à tort)
              </label>
              {retenue.on ? (
                <div className="mt-3 flex flex-col gap-2">
                  {retenue.lignes.map((line, index) => (
                    <div key={index} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_9rem_9rem_auto]">
                      <Field id={`dp-ret-dossier-${index}`} label={index === 0 ? "Dossier" : ""}>
                        <Input
                          id={`dp-ret-dossier-${index}`}
                          value={line.dossier}
                          placeholder="N° de dossier"
                          disabled={!canEdit}
                          onChange={(event) => setRetenue((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, dossier: event.target.value } : item)) }))}
                        />
                      </Field>
                      <Field id={`dp-ret-facture-${index}`} label={index === 0 ? "Ancienne facture" : ""}>
                        <Input
                          id={`dp-ret-facture-${index}`}
                          value={line.facture}
                          placeholder="N° de facture"
                          disabled={!canEdit}
                          onChange={(event) => setRetenue((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, facture: event.target.value } : item)) }))}
                        />
                      </Field>
                      <Field id={`dp-ret-date-${index}`} label={index === 0 ? "Date" : ""}>
                        <Input
                          id={`dp-ret-date-${index}`}
                          type="date"
                          value={line.date}
                          disabled={!canEdit}
                          onChange={(event) => setRetenue((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, date: event.target.value } : item)) }))}
                        />
                      </Field>
                      <Field id={`dp-ret-montant-${index}`} label={index === 0 ? "Montant versé à tort" : ""}>
                        <Input
                          id={`dp-ret-montant-${index}`}
                          value={line.montant}
                          inputMode="decimal"
                          disabled={!canEdit}
                          onChange={(event) => setRetenue((current) => ({ ...current, lignes: current.lignes.map((item, i) => (i === index ? { ...item, montant: event.target.value } : item)) }))}
                        />
                      </Field>
                      {canEdit && retenue.lignes.length > 1 ? (
                        <Button type="button" size="sm" variant="ghost" aria-label="Retirer ce dossier" onClick={() => setRetenue((current) => ({ ...current, lignes: current.lignes.filter((_, i) => i !== index) }))}>
                          <X />
                        </Button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                  {canEdit ? (
                    <div>
                      <Button type="button" size="sm" variant="outline" onClick={() => setRetenue((current) => ({ ...current, lignes: [...current.lignes, { dossier: "", facture: "", date: "", montant: "" }] }))}>
                        <Plus />
                        Ajouter un dossier
                      </Button>
                    </div>
                  ) : null}
                  <Field id="dp-ret-motif" label="Motif (facultatif, imprimé sous la liste)">
                    <Input id="dp-ret-motif" value={retenue.motif} disabled={!canEdit} onChange={(event) => setRetenue((current) => ({ ...current, motif: event.target.value }))} />
                  </Field>
                  <p className="text-sm font-medium">
                    Brut {Number.isFinite(gross) ? formatDA(gross) : "—"} − retenue {formatDA(deduction)} = net à payer {Number.isFinite(amount) ? formatDA(amount) : "—"}
                  </p>
                </div>
              ) : null}
            </div>
            <Field id="dp-pieces" label="Pièces jointes (une par ligne)" className="sm:col-span-2">
              <textarea
                id="dp-pieces"
                rows={5}
                value={values.pieces}
                disabled={!canEdit}
                onChange={(event) => setValues((current) => ({ ...current, pieces: event.target.value }))}
                className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </Field>
          </div>
          <p className="text-sm text-muted-foreground">
            {request.payment.invoices.length
              ? `Facture(s) du suivi : ${request.payment.invoices.map((invoice) => `${invoice.label} (${invoice.status === "REGLE" ? "réglée" : "en attente"})`).join(", ")}`
              : "Aucune facture du suivi reliée."}
          </p>
          {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
          {request.retenue ? (
            <Notice tone="info">
              <strong>Retenue de {formatDA(request.retenue.total)} enregistrée.</strong> La comptabilité réclame une facture d&apos;avoir : c&apos;est le prestataire qui l&apos;établit. Imprimez ce modèle déjà rempli (retenue, dossiers, client Allo Assistance) et envoyez-le-lui : il complète ses coordonnées, date et signe, puis vous gardez l&apos;exemplaire signé.
              <Link href={`/imprimer/avoir-retenue?id=${request.id}`} target="_blank" className={`${buttonVariants({ variant: "outline", size: "sm" })} mt-2 flex w-fit`}>
                <FileSignature />
                Imprimer l&apos;avoir à envoyer au prestataire
              </Link>
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {canEdit ? (
              <>
                <Button type="button" onClick={() => save(false)} disabled={pending}>
                  <Save />
                  Enregistrer
                </Button>
                {request.status === "a_valider" ? (
                  <Button type="button" variant="success" onClick={() => save(true)} disabled={pending}>
                    <CheckCircle2 />
                    Valider la demande
                  </Button>
                ) : null}
                <Button type="button" variant="outline" onClick={() => setPicker(true)}>
                  <Link2 />
                  Relier des factures
                </Button>
              </>
            ) : null}
            <Link href={`/imprimer/demandes?ids=${request.id}`} target="_blank" className={buttonVariants({ variant: "outline" })}>
              <Printer />
              Imprimer (PDF)
            </Link>
            {isAdmin ? (
              <Button type="button" variant="ghost" onClick={remove} disabled={pending}>
                <Trash2 />
                Supprimer
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-lg border bg-muted p-3">
        <div className="origin-top-left scale-75 sm:scale-90 xl:scale-75 2xl:scale-90">
          <DpSheet
            data={{
              ref: request.ref,
              date: values.date || null,
              beneficiaire: values.beneficiaire.toUpperCase(),
              adresse: values.adresse,
              montant: Number.isFinite(amount) ? amount : 0,
              nature: operator && telecom.periode ? natureWithMonths(values.nature, telecom) : refund.on ? (refund.compagnie ? refundNature({ compagnie: refund.compagnie, succursale: refund.compagnie === EMPLOYEES_COMPANY || chosen?.succursales.length ? refund.succursale : DIRECTION_GENERALE, agence: refund.agence.trim() }) : `${REFUND_NATURE} client`) : values.nature,
              mode: values.mode,
              produit: values.produit,
              pieces: values.pieces.split("\n").map((line) => line.trim()).filter(Boolean),
              retenue: retenue.on && deduction > 0 ? { lignes: retenueLines.filter((line) => Number.isFinite(line.montant) && line.montant > 0), motif: retenue.motif, total: deduction } : null,
            }}
          />
        </div>
      </div>
      <InvoicePickerDialog
        open={picker}
        onOpenChange={setPicker}
        title={`Relier la demande ${request.ref}`}
        description="Choisissez les factures fournisseurs payées par cette demande."
        confirmLabel="Relier"
        onConfirm={async (invoiceIds) => {
          const result = await linkRequestAction({ id: request.id, invoiceIds });
          if (!result.success) return result.error;
          setPicker(false);
          setMessage({ tone: "success", text: `${invoiceIds.length} facture(s) reliée(s).` });
          return null;
        }}
      />
    </div>
  );
}
