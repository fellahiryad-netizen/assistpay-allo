import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { can } from "@/features/access/services/access-rules";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { AutoSubmitSwitch } from "@/features/invoices/components/auto-submit-switch";
import { InvoiceImportDialog } from "@/features/invoices/components/invoice-import-dialog";
import { ProviderActivityKpi } from "@/features/invoices/components/provider-activity-kpi";
import { ProviderActivitySection } from "@/features/invoices/components/provider-activity-section";
import { ACTIVITIES, parseActivity, type Activity } from "@/features/invoices/lib/activity";
import { ProviderFiche } from "@/features/invoices/components/provider-fiche";
import { loadTracking } from "@/features/provider-tracking/services/tracking-service";
import { providerBalances } from "@/features/invoices/services/provider-service";
import { formatDA } from "@/utils/format";

export const metadata: Metadata = { title: "Suivi des paiements prestataires" };

const DESCRIPTIONS: Readonly<Record<Activity, string>> = {
  assistance: "Prestataires d'assistance routière : dépannage et remorquage.",
  bdg: "Prestataires de bris de glace.",
  autre: "Autres fournisseurs : TVA, TPA, IT et divers.",
};

/** Prestataires : soldes et impayés séparés par activité (assistance, BDG, autre), avec accès aux demandes de paiement. */
export default async function ProvidersPage({ searchParams }: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value) || undefined;
  const year = Number(one(raw.annee)) || undefined;
  const q = one(raw.q);
  const activity: Activity = parseActivity(one(raw.activite)) ?? "assistance";
  const fiche = one(raw.prestataire);
  const ficheYearRaw = one(raw.an);
  const ficheYear = ficheYearRaw === undefined ? new Date().getFullYear() : Number(ficheYearRaw) || 0;
  const showSettled = one(raw.soldes) === "1";
  const result = await providerBalances(user, { q, year });
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Prestataires indisponibles" message={result.error} />;
  const data = result.data;
  const { assistance, bdg, autre } = data.activities;

  /** Lien d'une carte : choisit l'activité, ou revient à toutes si elle est déjà choisie ; recherche, année et soldés sont conservés. */
  const kpiHref = (target: Activity): string => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (year) params.set("annee", String(year));
    if (showSettled) params.set("soldes", "1");
    params.set("activite", target);
    const search = params.toString();
    return search ? `/prestataires?${search}` : "/prestataires";
  };
  /** Lien vers la fiche d'un prestataire : même onglet, tableau de janvier à décembre (pas de fiche pour « Autre »). */
  const ficheHref = (tiers: string): string => `/prestataires?${new URLSearchParams({ activite: activity, prestataire: tiers }).toString()}`;
  const trackable = activity !== "autre";
  const tracking = trackable ? await loadTracking(user) : null;
  const transferOnly = tracking && tracking.success ? tracking.data.transferOnly.filter((item) => item.activity === activity && (!q || item.name.toLowerCase().includes(q.toLowerCase())) && (!year || (tracking.data.transfers[item.name] ?? []).some((t) => t.month.startsWith(String(year))))) : [];

  return (
    <>
      <PageHeader
        title="Suivi des paiements prestataires"
        description={`À payer : Assistance ${formatDA(assistance.due)} · BDG ${formatDA(bdg.due)} · Autre ${formatDA(autre.due)}, soit ${formatDA(data.due)} sur ${data.pending} facture(s) impayée(s).`}
        actions={
          data.canEdit ? (
            <>
              <Link href="/prestataires/suivi" className={buttonVariants({ variant: "outline" })}>
                Tableau de bord des paiements
              </Link>
              {can(user, "A_IMPORT", "EDIT") ? <InvoiceImportDialog /> : null}
              <Link href="/factures/nouvelle?sens=DEBIT" className={buttonVariants()}>
                <Plus />
                Ajouter une facture prestataire
              </Link>
            </>
          ) : undefined
        }
      />
      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        {ACTIVITIES.map((target) => (
          <ProviderActivityKpi key={target} group={data.activities[target]} href={kpiHref(target)} active={activity === target} />
        ))}
      </div>
      <form method="get" className="mb-5 grid grid-cols-1 items-center gap-2 sm:grid-cols-5" role="search">
        <Input name="q" defaultValue={q ?? ""} placeholder="Nom du prestataire…" aria-label="Recherche" className="sm:col-span-2" />
        <NativeSelect name="annee" defaultValue={year ? String(year) : ""} aria-label="Année">
          <option value="">Toutes les années</option>
          {data.years.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </NativeSelect>
        <input type="hidden" name="activite" value={activity} />
        <AutoSubmitSwitch name="soldes" label="Afficher les soldés" defaultChecked={showSettled} />
        <Button type="submit">Filtrer</Button>
      </form>
      {fiche && trackable ? (
        tracking && tracking.success ? (
          <ProviderFiche
            tiers={fiche}
            activity={activity as "assistance" | "bdg"}
            year={ficheYear}
            data={tracking.data}
            canExport={can(user, "A_EXPORT", "EDIT")}
            yearHref={(value) => `/prestataires?${new URLSearchParams({ activite: activity, prestataire: fiche, an: String(value) }).toString()}`}
            backHref={`/prestataires?activite=${activity}`}
          />
        ) : (
          <StateMessage kind="error" title="Fiche indisponible" message={tracking && !tracking.success ? tracking.error : "Fiche indisponible."} />
        )
      ) : (
        <>
          <ProviderActivitySection group={data.activities[activity]} showSettled={showSettled} canEdit={data.canEdit} year={year} description={DESCRIPTIONS[activity]} ficheHref={trackable ? ficheHref : undefined} />
          {transferOnly.length ? (
            <section aria-label="Virements sans facture" className="mt-6 flex flex-col gap-2">
              <h2 className="text-base font-semibold">Payés par fichier de virements, sans facture saisie ({transferOnly.length})</h2>
              <p className="text-sm text-muted-foreground">Bénéficiaires trouvés dans les fichiers de virements {activity === "bdg" ? "BDG" : "assistance"} importés, sans facture rattachée dans le CRM. Cliquez sur un nom pour voir ses virements mois par mois.</p>
              <div className="overflow-x-auto rounded-lg border bg-card">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="p-2 font-medium">Bénéficiaire</th>
                      <th className="p-2 text-right font-medium">Virements</th>
                      <th className="p-2 text-right font-medium">Total viré</th>
                      <th className="p-2 font-medium">Dernier mois</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transferOnly.map((item) => (
                      <tr key={item.name} className="border-t">
                        <td className="p-2">
                          <Link href={ficheHref(item.name)} className="font-medium hover:underline">
                            {item.name}
                          </Link>
                        </td>
                        <td className="p-2 text-right tabular-nums">{item.count}</td>
                        <td className="p-2 text-right tabular-nums">{formatDA(item.montant)}</td>
                        <td className="p-2">{item.last}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}
