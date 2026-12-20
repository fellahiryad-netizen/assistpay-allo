import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { TelecomScreen } from "@/features/telecom/components/telecom-screen";
import { telecomRecap } from "@/features/telecom/services/telecom-service";
import { todayIso } from "@/utils/dates";

export const metadata: Metadata = { title: "Suivi télécom" };

/** Récapitulatif des paiements Algérie Télécom, Ooredoo, Mobilis et Djezzy (risque de blocage des lignes), lu dans les factures fournisseurs et les demandes de paiement. Ouvert à tous les utilisateurs connectés. */
export default async function TelecomPage(): Promise<React.JSX.Element> {
  const user = await requireUser();
  const result = await telecomRecap(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Suivi télécom indisponible" message={result.error} />;
  return (
    <>
      <PageHeader title="Suivi télécom" description="Ce qui est payé, ce qui reste à payer et les mois sans rien, par opérateur : un retard peut bloquer les lignes." />
      <TelecomScreen items={result.data} today={todayIso()} />
    </>
  );
}
