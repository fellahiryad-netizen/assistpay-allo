import type { Metadata } from "next";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { PrintToolbar } from "@/components/common/print-toolbar";
import { StateMessage } from "@/components/common/state-message";
import { InvoiceRecapSheet } from "@/features/invoices/components/invoice-recap-sheet";
import { getInvoiceForRecap } from "@/features/invoices/services/invoice-service";

export const metadata: Metadata = { title: "Récapitulatif de facture" };

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** Impression du récapitulatif d'une facture partenaire (A4, papier à en-tête). */
export default async function PrintInvoiceRecapPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const parsed = idSchema.safeParse(Array.isArray(raw.id) ? raw.id[0] : raw.id);
  if (!parsed.success) return <StateMessage kind="error" title="Facture inconnue" className="mx-auto max-w-xl" />;
  const result = await getInvoiceForRecap(user, parsed.data);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Récapitulatif indisponible" message={result.error} className="mx-auto max-w-xl" />;
  return (
    <>
      <PrintToolbar title={`Facture ${result.data.numero || ""} — A4 portrait, à imprimer sur le papier à en-tête`.trim()} />
      <div className="overflow-x-auto">
        <InvoiceRecapSheet invoice={result.data} />
      </div>
    </>
  );
}
