import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ChequesRemisePanel } from "@/features/cheques/components/cheques-remise-panel";
import { listChequeRemises } from "@/features/cheques/services/cheque-remise-service";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { can } from "@/features/access/services/access-rules";
import { ReceivablesFilters } from "@/features/receivables/components/receivables-filters";
import { ReceivablesView } from "@/features/receivables/components/receivables-view";
import { receivablesQuerySchema } from "@/features/receivables/schemas";
import { getReceivables } from "@/features/receivables/services/receivables-service";
import { cn } from "@/utils/cn";
import { todayIso } from "@/utils/dates";
import { formatDate } from "@/utils/format";

export const metadata: Metadata = { title: "Créances par compagnie" };

/** Vue globale des créances : factures partenaires en attente, par compagnie. */
export default async function ReceivablesPage({ searchParams }: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value) || undefined;
  const query = receivablesQuerySchema.parse({ annee: one(raw.annee), activite: one(raw.activite), detail: one(raw.detail), anc: one(raw.anc) });
  const result = await getReceivables(user, query);
  if (!result.success) {
    return (
      <StateMessage
        kind={result.code === "FORBIDDEN" ? "forbidden" : "error"}
        title={result.code === "FORBIDDEN" ? "Les créances ne font pas partie de vos accès" : "Créances indisponibles"}
        message={result.error}
      />
    );
  }
  const { summary, years } = result.data;
  const cheques = await listChequeRemises(user);
  const onRemise = one(raw.onglet) === "remise";
  const enRoute = cheques.success ? cheques.data.remises.filter((remise) => remise.state === "en_remise").length : 0;
  return (
    <>
      <PageHeader title="Créances par compagnie" description={`Factures partenaires en attente d'encaissement, situation au ${formatDate(summary.asOf)}.`} />
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Sections des créances">
        <Link href="/creances" aria-current={onRemise ? undefined : "page"} className={cn(buttonVariants({ size: "sm", variant: onRemise ? "outline" : "default" }))}>
          Créances
        </Link>
        <Link href="/creances?onglet=remise" aria-current={onRemise ? "page" : undefined} className={cn(buttonVariants({ size: "sm", variant: onRemise ? "default" : "outline" }))}>
          Chèques et virements à recevoir {enRoute > 0 ? <Badge variant={onRemise ? "muted" : "warning"}>{enRoute}</Badge> : null}
        </Link>
      </nav>
      {onRemise ? (
        cheques.success ? (
          <ChequesRemisePanel remises={cheques.data.remises} candidates={cheques.data.candidates} canEdit={cheques.data.canEdit} today={todayIso()} />
        ) : (
          <StateMessage kind="error" title="Remises de chèques indisponibles" message={cheques.error} />
        )
      ) : (
        <>
      <ReceivablesFilters years={years} query={result.data.query} canExport={can(user, "A_EXPORT", "EDIT")} companies={summary.companies.map((row) => row.company)} />
      <ReceivablesView summary={summary} query={result.data.query} detail={result.data.detail} canExport={can(user, "A_EXPORT", "EDIT")} canRelance={result.data.canRelance} />
        </>
      )}
    </>
  );
}
