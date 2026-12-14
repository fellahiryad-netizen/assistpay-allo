import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { TabsNav } from "@/components/common/tabs-nav";
import { PlatformAccessApp } from "@/features/platform-access/components/platform-access-app";
import { listPlatformAccounts } from "@/features/platform-access/services/platform-access-service";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Accès plateforme" };

const querySchema = z.object({ pf: z.enum(["CAAR", "CAAT"]).catch("CAAR") });

/** Accès plateforme CALL360 : comptes des agences CAAR et CAAT, réservés à la direction et à l'administrateur du suivi. */
export default async function PlatformAccessPage({ searchParams }: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const { pf } = querySchema.parse(await searchParams);
  const result = await listPlatformAccounts(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Accès plateforme indisponibles" message={result.error} />;
  const count = (plateforme: "CAAR" | "CAAT"): number => result.data.filter((account) => account.plateforme === plateforme && !account.archive).length;
  return (
    <>
      <PageHeader title="Accès plateforme" description="Comptes CALL360 des agences et des succursales. Chaque ajout ou changement est écrit dans le journal." />
      <TabsNav
        tabs={[
          { href: "/acces-plateforme?pf=CAAR", label: "CAAR", active: pf === "CAAR", count: count("CAAR") },
          { href: "/acces-plateforme?pf=CAAT", label: "CAAT", active: pf === "CAAT", count: count("CAAT") },
        ]}
      />
      <PlatformAccessApp key={pf} plateforme={pf} accounts={result.data.filter((account) => account.plateforme === pf)} />
    </>
  );
}
