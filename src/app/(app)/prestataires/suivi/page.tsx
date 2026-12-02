import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { can } from "@/features/access/services/access-rules";
import { TrackingDashboard } from "@/features/provider-tracking/components/tracking-dashboard";
import { loadTracking } from "@/features/provider-tracking/services/tracking-service";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Suivi des paiements prestataires" };

/** Suivi des paiements des prestataires d'assistance routière et de bris de glace : ce qui est débloqué, la dernière facture payée et ce qui reste en attente. */
export default async function ProviderTrackingPage(): Promise<React.JSX.Element> {
  const user = await requireUser();
  const result = await loadTracking(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Suivi des paiements indisponible" message={result.error} />;
  return (
    <>
      <PageHeader title="Suivi des paiements prestataires" description="Assistance routière et bris de glace : pour chaque prestataire, tout ce qui a été débloqué, la dernière facture payée (montant, numéro, date) et ce qui reste en attente." />
      <TrackingDashboard data={result.data} canExport={can(user, "A_EXPORT", "EDIT")} />
    </>
  );
}
