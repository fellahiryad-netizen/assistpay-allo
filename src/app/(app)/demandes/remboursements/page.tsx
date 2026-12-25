import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { summarizeRefunds } from "@/features/refunds/lib/refunds";
import { getRefundCompanies, listRefunds } from "@/features/refunds/services/refund-service";
import { formatDA, formatDate } from "@/utils/format";
import { withBasePath } from "@/lib/base-path";

export const metadata: Metadata = { title: "Remboursements clients" };

/** Extraction des remboursements clients : par compagnie, et par succursale pour CAAT et CAAR, à partager avec les partenaires. */
export default async function RefundsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";
  const annee = Number(one(raw.annee)) || null;
  const compagnie = one(raw.compagnie);
  const succursale = compagnie ? one(raw.succursale) : "";
  const result = await listRefunds(user, { annee, compagnie, succursale });
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Remboursements indisponibles" message={result.error} />;
  const companies = await getRefundCompanies();
  const { rows, years, incomplete, succursales } = result.data;
  const summary = summarizeRefunds(rows);
  const total = rows.reduce((sum, row) => sum + row.montant, 0);
  const link = (patch: Record<string, string>): string => {
    const params = new URLSearchParams({ ...(annee ? { annee: String(annee) } : {}), ...(compagnie ? { compagnie } : {}), ...(succursale ? { succursale } : {}), ...patch });
    for (const [key, value] of [...params.entries()]) if (!value) params.delete(key);
    const query = params.toString();
    return `/demandes/remboursements${query ? `?${query}` : ""}`;
  };
  const chip = (active: boolean): string => buttonVariants({ size: "sm", variant: active ? "default" : "outline" });
  const exportHref = `/api/demandes/remboursements?${new URLSearchParams({ ...(annee ? { annee: String(annee) } : {}), ...(compagnie ? { compagnie } : {}), ...(succursale ? { succursale } : {}) }).toString()}`;
  return (
    <>
      <PageHeader
        title="Remboursements clients"
        description={`${rows.length} remboursement(s) · ${formatDA(total)}`}
        actions={
          <>
            <Link href="/demandes" className={buttonVariants({ variant: "ghost" })}>
              <ArrowLeft />
              Demandes de paiement
            </Link>
            <a href={withBasePath(exportHref)} className={buttonVariants()}>
              <Download />
              {succursale ? `Exporter ${compagnie} · ${succursale}` : "Exporter en Excel"}
            </a>
          </>
        }
      />
      {incomplete > 0 ? (
        <p role="alert" className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <strong className="text-destructive">{incomplete} remboursement(s) incomplet(s)</strong> : la compagnie n&apos;est pas choisie, ils ne figurent pas dans ces totaux.{" "}
          <Link href="/demandes?filtre=incomplete" className="font-semibold underline">
            Les compléter
          </Link>
        </p>
      ) : null}
      <div className="mb-2 flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-muted-foreground">Année</span>
        <Link href={link({ annee: "" })} className={chip(!annee)}>
          Toutes
        </Link>
        {years.map((year) => (
          <Link key={year} href={link({ annee: String(year) })} className={chip(annee === year)}>
            {year}
          </Link>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-muted-foreground">Compagnie</span>
        <Link href={link({ compagnie: "", succursale: "" })} className={chip(!compagnie)}>
          Toutes
        </Link>
        {companies.map((company) => (
          <Link key={company.nom} href={link({ compagnie: company.nom, succursale: "" })} className={chip(compagnie === company.nom)}>
            {company.nom}
          </Link>
        ))}
      </div>
      {compagnie && succursales.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground">Succursale</span>
          <Link href={link({ succursale: "" })} className={chip(!succursale)}>
            Toutes
          </Link>
          {succursales.map((name) => (
            <Link key={name} href={link({ succursale: name })} className={chip(succursale === name)}>
              {name}
            </Link>
          ))}
        </div>
      ) : null}
      {rows.length === 0 ? (
        <StateMessage kind="empty" title="Aucun remboursement" message="Les remboursements apparaissent ici quand une demande de paiement a pour nature « Remboursement client » avec une compagnie." />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Compagnie</TableHead>
                    <TableHead className="text-right">Nombre</TableHead>
                    <TableHead className="text-right">Montant</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.byCompany.map((item) => (
                    <TableRow key={item.label}>
                      <TableCell className="font-medium">{item.label}</TableCell>
                      <TableCell className="text-right tabular-nums">{item.count}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatDA(item.total)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-semibold">Total</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{rows.length}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatDA(total)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
            {summary.bySuccursale.map((group) => (
              <div key={group.compagnie} className="rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{group.compagnie} · succursale</TableHead>
                      <TableHead className="text-right">Nombre</TableHead>
                      <TableHead className="text-right">Montant</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {group.rows.map((item) => (
                      <TableRow key={item.label}>
                        <TableCell className="font-medium">{item.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.count}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatDA(item.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </div>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Demande</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Compagnie</TableHead>
                  <TableHead>Succursale</TableHead>
                  <TableHead>Agence</TableHead>
                  <TableHead>Bénéficiaire</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link href={`/demandes/${row.id}`} className="font-medium hover:underline">
                        {row.ref}
                      </Link>
                    </TableCell>
                    <TableCell>{row.date ? formatDate(row.date) : "—"}</TableCell>
                    <TableCell>{row.compagnie}</TableCell>
                    <TableCell>{row.succursale || "—"}</TableCell>
                    <TableCell>{row.agence || "—"}</TableCell>
                    <TableCell>{row.beneficiaire}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{formatDA(row.montant)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </>
  );
}
