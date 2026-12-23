import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PrintToolbar } from "@/components/common/print-toolbar";
import { StateMessage } from "@/components/common/state-message";
import { AvoirRetenueDocument } from "@/features/payment-requests/components/avoir-retenue-document";
import { getAvoirRetenueForPrint } from "@/features/payment-requests/services/avoir-retenue-service";

export const metadata: Metadata = { title: "Avoir sur retenue" };

/** Impression de la facture d'avoir à faire signer au prestataire, pour une demande de paiement avec retenue. */
export default async function PrintAvoirRetenuePage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const id = typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : "";
  const version = typeof raw.v === "string" && /^\d{1,3}$/.test(raw.v) ? Number(raw.v) : undefined;
  const auto = raw.auto === "1";
  const result = id ? await getAvoirRetenueForPrint(user, id, version) : null;
  if (!result?.success) {
    const blocked = result?.code === "VALIDATION";
    return (
      <StateMessage
        kind="empty"
        title={blocked ? "Impression bloquée : coordonnées du prestataire à compléter" : "Aucun avoir à imprimer"}
        message={result && !result.success ? result.error : "Aucune retenue sur cette demande."}
        className="mx-auto max-w-xl"
      />
    );
  }
  const data = result.data;
  return (
    <>
      <PrintToolbar title={`Avoir ${data.num}${version !== undefined ? " (ancienne version)" : ""}`} autoPrint={auto} />
      <AvoirRetenueDocument data={data} />
    </>
  );
}
