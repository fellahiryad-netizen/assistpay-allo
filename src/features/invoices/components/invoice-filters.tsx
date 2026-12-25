import { Search } from "lucide-react";
import { KeepScroll } from "@/components/common/keep-scroll";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIVITIES, ACTIVITY_LABELS } from "@/features/invoices/lib/activity";
import type { InvoiceQuery } from "@/features/invoices/schemas";
import { INVOICE_STATUS_KEYS, SENS_LABELS, STATUS_LABELS, type InvoiceFilterOptions } from "@/features/invoices/types";
import { withBasePath } from "@/lib/base-path";

/** Propriétés des filtres de la liste. */
export interface InvoiceFiltersProps {
  query: InvoiceQuery;
  options: InvoiceFilterOptions;
}

/**
 * Filtres de la liste des factures. Formulaire GET : les filtres vivent dans l'URL
 * (partageables, conservés au rechargement) et fonctionnent sans JavaScript.
 */
export function InvoiceFilters({ query, options }: Readonly<InvoiceFiltersProps>): React.JSX.Element {
  return (
    <form method="get" data-keep-scroll className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6" role="search">
      <KeepScroll />
      {/* Le classement (partenaire / fournisseur, mois) survit à une recherche ; `sens0` permet à la page d'abandonner le partenaire si le sens change. */}
      {query.p ? <input type="hidden" name="p" value={query.p} /> : null}
      {query.mois ? <input type="hidden" name="mois" value={query.mois} /> : null}
      {query.fam ? <input type="hidden" name="fam" value={query.fam} /> : null}
      <input type="hidden" name="sens0" value={query.sens ?? "-"} />
      <div className="relative sm:col-span-2">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" defaultValue={query.q ?? ""} placeholder="Tiers, numéro, libellé, montant…" className="pl-9" aria-label="Recherche" />
      </div>
      <div className="relative">
        <Input name="m" defaultValue={query.m ?? ""} inputMode="decimal" autoComplete="off" placeholder="Montant (ex. 5 435 384,50)" aria-label="Recherche par montant" />
      </div>
      <Input name="d" type="date" defaultValue={query.d ?? ""} aria-label="Date de règlement (date de réception du virement)" title="Date de règlement : date de réception du virement ou du chèque" />
      <NativeSelect name="sens" defaultValue={query.sens ?? ""} aria-label="Sens">
        {options.sens.length > 1 ? <option value="">Crédit et débit</option> : null}
        {options.sens.map((sens) => (
          <option key={sens} value={sens}>
            {SENS_LABELS[sens]}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect name="status" defaultValue={query.status ?? ""} aria-label="État">
        <option value="">Tous les états</option>
        {INVOICE_STATUS_KEYS.map((status) => (
          <option key={status} value={status}>
            {STATUS_LABELS[status]}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect name="annee" defaultValue={query.annee ? String(query.annee) : ""} aria-label="Année">
        <option value="">Toutes les années</option>
        {options.years.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect name="categorie" defaultValue={query.categorie ?? ""} aria-label="Catégorie">
        <option value="">Toutes les catégories</option>
        {options.categories.map((categorie) => (
          <option key={categorie} value={categorie}>
            {categorie}
          </option>
        ))}
      </NativeSelect>
      {query.sens === "DEBIT" ? (
        <NativeSelect name="activite" defaultValue={query.activite ?? ""} aria-label="Activité">
          <option value="">Toutes les activités</option>
          {ACTIVITIES.map((activity) => (
            <option key={activity} value={activity}>
              {ACTIVITY_LABELS[activity]}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      <NativeSelect name="tri" defaultValue={query.tri ?? "creation"} aria-label="Classement">
        <option value="creation">Date de création : récente d'abord</option>
        <option value="creation-ancien">Date de création : ancienne d'abord</option>
        <option value="recent">Date de facture : récente d'abord</option>
        <option value="ancien">Date de facture : ancienne d'abord</option>
      </NativeSelect>
      <NativeSelect name="n" defaultValue={query.n ?? "100"} aria-label="Nombre de lignes affichées">
        <option value="50">Afficher 50 lignes</option>
        <option value="100">Afficher 100 lignes</option>
        <option value="200">Afficher 200 lignes</option>
        <option value="tout">Tout afficher (jusqu'à 1 000)</option>
      </NativeSelect>
      {options.branches.length > 0 ? (
        <NativeSelect name="succursale" defaultValue={query.succursale ?? ""} aria-label="Succursale">
          <option value="">Toutes les succursales</option>
          {options.branches.map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      <div className="flex gap-2 sm:col-span-2 lg:col-span-6 lg:justify-end">
        <Button type="submit" className="flex-1 sm:flex-none">
          Filtrer
        </Button>
        <Button type="reset" variant="ghost" asChild>
          <a href={withBasePath(query.sens ? `/factures?sens=${query.sens}` : "/factures")}>Réinitialiser</a>
        </Button>
      </div>
    </form>
  );
}
