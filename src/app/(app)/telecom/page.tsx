import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { TelecomScreen } from "@/features/telecom/components/telecom-screen";
import { listTelecom } from "@/features/telecom/services/telecom-service";
import { canAccessTreasury } from "@/features/treasury/services/treasury-access";
import { todayIso } from "@/utils/dates";

export const metadata: Metadata = { title: "Suivi télécom" };

/** Suivi des factures et paiements Algérie Télécom, Ooredoo et Mobilis (risque de blocage des lignes). Réservé à l'Administrateur, la Direction et la Comptable. */
export default async function TelecomPage(): Promise<React.JSX.Element> {
  const user = await requireUser();
  if (!canAccessTreasury(user)) return <StateMessage kind="forbidden" title="Suivi télécom" message="Cet onglet est réservé à l'administrateur, à la direction et à la comptable." />;
  const result = await listTelecom(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Suivi télécom indisponible" message={result.error} />;
  return (
    <>
      <PageHeader title="Suivi télécom" description="Factures à récupérer, à payer et payées pour Algérie Télécom, Ooredoo et Mobilis : un retard peut bloquer les lignes." />
      <TelecomScreen entries={result.data} today={todayIso()} canDelete={canAccessTreasury(user, "settings")} />
    </>
  );
}
