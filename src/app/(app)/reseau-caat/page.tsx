import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { can } from "@/features/access/services/access-rules";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { CaatReseauTable } from "@/features/caat/components/caat-reseau-table";
import { listReseauCaat } from "@/features/caat/services/caat-reseau";

export const metadata: Metadata = { title: "Réseau CAAT" };

/** Réseau commercial CAAT Assurance : agences directes et agents agréés par succursale, avec ajout et modification. */
export default async function CaatReseauPage(): Promise<React.JSX.Element> {
  const user = await requireUser();
  const result = await listReseauCaat(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Réseau CAAT indisponible" message={result.error} />;
  return (
    <>
      <PageHeader title="Réseau CAAT" description="Agences directes et agents généraux agréés de chaque succursale CAAT Assurance. Vous pouvez modifier une agence, en ajouter une ou l'archiver ; chaque changement est écrit au journal." />
      <CaatReseauTable rows={result.data} canEdit={can(user, "FCLI", "EDIT")} />
    </>
  );
}
