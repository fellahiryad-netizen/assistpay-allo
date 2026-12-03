import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { TabsNav } from "@/components/common/tabs-nav";
import { DuplicatesPanel } from "@/features/invoices/components/duplicates-panel";
import { listDuplicates } from "@/features/invoices/services/duplicate-service";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Doublons fournisseurs" };

/** Factures fournisseurs qui ressemblent à des doublons, pour annuler ou supprimer les fausses. */
export default async function DuplicatesPage(): Promise<React.JSX.Element> {
  const user = await requireUser();
  const result = await listDuplicates(user);
  return (
    <>
      <PageHeader title="Factures fournisseurs" description="Doublons possibles : même numéro pour un même prestataire, ou même montant à la même date." />
      <TabsNav
        tabs={[
          { href: "/factures?sens=DEBIT", label: "Toutes", active: false },
          { href: "/factures?sens=DEBIT&status=EN_ATTENTE", label: "À régler", active: false },
          { href: "/factures?sens=DEBIT&status=REGLE", label: "Réglées", active: false },
          { href: "/factures/doublons", label: "Doublons", active: true, count: result.success ? result.data.groups.filter((g) => g.urgent).length : undefined },
        ]}
      />
      {result.success ? <DuplicatesPanel groups={result.data.groups} canDelete={result.data.canDelete} canEdit={result.data.canEdit} isAdmin={result.data.isAdmin} ignoredCount={result.data.ignoredCount} /> : <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Doublons indisponibles" message={result.error} />}
    </>
  );
}
