import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PrintToolbar } from "@/components/common/print-toolbar";
import { StateMessage } from "@/components/common/state-message";
import { AvoirRetenueDocument } from "@/features/payment-requests/components/avoir-retenue-document";
import { buildAvoirRetenue } from "@/features/payment-requests/lib/avoir-retenue";
import { getRequest } from "@/features/payment-requests/services/payment-request-service";

export const metadata: Metadata = { title: "Avoir sur retenue" };

/** Impression de la facture d'avoir à faire signer au prestataire, pour une demande de paiement avec retenue. */
export default async function PrintAvoirRetenuePage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const id = typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : "";
  const result = id ? await getRequest(user, id) : null;
  const data = result?.success ? buildAvoirRetenue(result.data.request) : null;
  if (!data) return <StateMessage kind="empty" title="Aucune retenue sur cette demande : pas d'avoir à imprimer" className="mx-auto max-w-xl" />;
  return (
    <>
      <PrintToolbar title={`Avoir ${data.num}`} autoPrint={false} />
      <AvoirRetenueDocument data={data} />
    </>
  );
}
