import type { Metadata } from "next";
import Link from "next/link";
import { Download, Lock } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { HrAnomalies } from "@/features/hr/components/hr-anomalies";
import { HrAmountDetail } from "@/features/hr/components/hr-amount-detail";
import { HrAddCell } from "@/features/hr/components/hr-add-cell";
import { HrEntryDialog } from "@/features/hr/components/hr-entry-dialog";
import { hrQuerySchema } from "@/features/hr/schemas";
import { listHr } from "@/features/hr/services/hr-service";
import { HR_GROUP_LABELS, type HrBankInfo, type HrGroup, type HrTotals } from "@/features/hr/types";
import { cn } from "@/utils/cn";
import { MONTHS_FR, todayIso } from "@/utils/dates";
import { formatDA, formatDate } from "@/utils/format";
import { withBasePath } from "@/lib/base-path";

export const metadata: Metadata = { title: "RH (salaires)" };

const GROUPS: HrGroup[] = ["sal", "cnas", "g50", "autre"];
/** Nature proposée quand on ajoute une saisie depuis une case à 0 de la synthèse mensuelle. */
const GROUP_DEFAULT_NATURE: Readonly<Record<HrGroup, string>> = { sal: "Salaire", cnas: "CNAS", g50: "G50", autre: "Avance sur salaire" };
const sum = (totals: HrTotals): number => GROUPS.reduce((acc, group) => acc + totals[group], 0);
const monthLabel = (key: string): string => (key ? `${MONTHS_FR[Number(key.slice(5)) - 1] ?? ""} ${key.slice(0, 4)}` : "Date non renseignée");

/** Pastille de rapprochement d'une écriture avec le relevé bancaire. */
function BankBadge({ info }: Readonly<{ info: HrBankInfo }>): React.JSX.Element {
  if (info.status === "na") return <span className="text-muted-foreground">—</span>;
  if (info.status === "non_trouve") return <Badge variant="destructive">Non trouvé au relevé</Badge>;
  const where = info.date ? `${formatDate(info.date)}${info.libelle ? ` : ${info.libelle}` : ""}` : "";
  return (
    <div className="max-w-56">
      <Badge variant={info.status === "rapproche" ? "success" : "warning"}>{info.status === "rapproche" ? "Rapproché" : `Probable${info.detail ? ` (${info.detail})` : ""}`}</Badge>
      {where ? <p className="mt-0.5 truncate text-muted-foreground" title={where}>{where}</p> : null}
    </div>
  );
}

/** RH : salaires, cotisations et charges de personnel (confidentiel). */
export default async function HrPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value) || undefined;
  const query = hrQuerySchema.parse({ annee: one(raw.annee), mois: one(raw.mois), nature: one(raw.nature), groupe: one(raw.groupe), q: one(raw.q), releve: one(raw.releve), anomalies: one(raw.anomalies) });
  const result = await listHr(user, query);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="RH indisponible" message={result.error} />;
  const data = result.data;
  const today = todayIso();
  const link = (patch: Record<string, string | undefined>): string => {
    const params = new URLSearchParams();
    const merged = { annee: String(data.year), mois: query.mois, nature: query.nature, groupe: query.groupe, q: query.q, releve: query.releve, anomalies: query.anomalies, ...patch };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    return `/rh?${params.toString()}`;
  };
  const exportParams = new URLSearchParams(Object.entries({ annee: String(data.year), mois: query.mois ?? "", nature: query.nature ?? "", q: query.q ?? "" }).filter(([, value]) => value));
  return (
    <>
      <PageHeader
        title="RH (salaires)"
        description="Salaires, CNAS / CASNOS, G50 / IRG, avances et primes. Le total de chaque mois est reporté dans le suivi des factures (ligne agrégée)."
        actions={
          <>
            <Badge variant="destructive">
              <Lock className="size-3" aria-hidden />
              Confidentiel
            </Badge>
            <a href={withBasePath(`/api/rh/export?${exportParams.toString()}`)} className={buttonVariants({ variant: "outline" })}>
              <Download />
              Exporter en Excel
            </a>
            {data.canEdit ? <HrEntryDialog beneficiaries={data.beneficiaries} today={today} /> : null}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-1">
        {[...data.years.map(String), "all"].map((year) => (
          <Link key={year} href={link({ annee: year, mois: undefined })} className={buttonVariants({ size: "sm", variant: String(data.year) === year ? "default" : "outline" })}>
            {year === "all" ? "Toutes" : year}
          </Link>
        ))}
      </div>
      <HrAnomalies
        anomalies={data.anomalies}
        entries={data.anomalyEntries}
        keysByKind={data.openKeysByKind}
        validated={data.validatedAnomalies}
        total={data.anomalyCount}
        showAllHref={query.anomalies === "tout" || data.anomalyCount <= data.anomalies.length ? null : link({ anomalies: "tout" })}
        showLessHref={query.anomalies === "tout" && data.anomalyCount > 60 ? link({ anomalies: undefined }) : null}
        canEdit={data.canEdit}
        beneficiaries={data.beneficiaries}
        today={today}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[...GROUPS.map((group) => ({ label: HR_GROUP_LABELS[group], value: data.totals[group], group: group as HrGroup | undefined })), { label: "Total charges de personnel", value: sum(data.totals), group: undefined as HrGroup | undefined }].map(({ label, value, group }) => (
          <Link key={label} href={link({ groupe: group, mois: undefined, nature: undefined })} title="Voir les écritures concernées" className={cn("rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", query.groupe === group && "ring-2 ring-primary")}>
            <Card className="p-3 transition-colors hover:bg-primary/5">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-lg font-semibold tabular-nums">{formatDA(value)}</p>
            </Card>
          </Link>
        ))}
      </div>
      <h2 className="mb-2 mt-6 text-lg font-semibold">Synthèse mensuelle</h2>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mois</TableHead>
              {GROUPS.map((group) => (
                <TableHead key={group} className="text-right">
                  {HR_GROUP_LABELS[group]}
                </TableHead>
              ))}
              <TableHead className="text-right">Total du mois</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.months.map((month) => (
              <TableRow key={month.key || "nd"} className={cn((query.mois ?? "") === (month.key || "nd") && "bg-primary/5")}>
                <TableCell>
                  <Link href={link({ mois: month.key || "nd" })} className="font-medium hover:underline">
                    {monthLabel(month.key)}
                  </Link>
                </TableCell>
                {GROUPS.map((group) => (
                  <TableCell key={group} className="text-right tabular-nums">
                    {data.canEdit && month.key && month.totals[group] === 0 ? (
                      <HrAddCell label={formatDA(month.totals[group])} mois={month.key} nature={GROUP_DEFAULT_NATURE[group]} beneficiaries={data.beneficiaries} today={today} />
                    ) : (
                      <Link href={link({ mois: month.key || "nd", groupe: group })} className="rounded px-1 hover:bg-primary/10 hover:text-primary hover:underline" title="Voir les écritures">
                        {formatDA(month.totals[group])}
                      </Link>
                    )}
                  </TableCell>
                ))}
                <TableCell className="text-right font-semibold tabular-nums">
                  <Link href={link({ mois: month.key || "nd", groupe: undefined })} className="rounded px-1 hover:bg-primary/10 hover:text-primary hover:underline" title="Voir toutes les écritures du mois">
                    {formatDA(sum(month.totals))}
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="mb-2 mt-6 flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-semibold">Saisies</h2>
        <p className="text-sm text-muted-foreground">
          {data.totalCount} saisie(s), total {formatDA(data.totalAmount)}
        </p>
      </div>
      <form action={withBasePath("/rh")} className="mb-3 flex flex-wrap gap-2">
        <input type="hidden" name="annee" value={String(data.year)} />
        <Input name="q" defaultValue={query.q ?? ""} placeholder="Rechercher un employé, un organisme, un libellé" aria-label="Rechercher dans le RH" className="max-w-sm" />
        <NativeSelect name="nature" defaultValue={query.nature ?? ""} aria-label="Nature" className="w-56">
          <option value="">Toutes les natures</option>
          {data.natures.map((nature) => (
            <option key={nature}>{nature}</option>
          ))}
        </NativeSelect>
        <NativeSelect name="mois" defaultValue={query.mois ?? ""} aria-label="Mois" className="w-48">
          <option value="">Tous les mois</option>
          {data.months
            .filter((month) => month.key)
            .map((month) => (
              <option key={month.key} value={month.key}>
                {monthLabel(month.key)}
              </option>
            ))}
        </NativeSelect>
        <NativeSelect name="releve" defaultValue={query.releve ?? ""} aria-label="Rapprochement avec le relevé" className="w-60">
          <option value="">Toutes (relevé)</option>
          <option value="verifier">À vérifier ({data.notFoundCount} non trouvée(s), {data.probableCount} probable(s))</option>
        </NativeSelect>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Filtrer
        </button>
      </form>
      {data.entries.length === 0 ? (
        <StateMessage kind="empty" title="Aucune saisie" message="Aucune saisie RH ne correspond aux filtres." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Nature</TableHead>
                <TableHead>Employé / organisme</TableHead>
                <TableHead>Libellé</TableHead>
                <TableHead className="text-right">Montant</TableHead>
                <TableHead>Règlement</TableHead>
                <TableHead>Relevé</TableHead>
                <TableHead>Par</TableHead>
                {data.canEdit ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap">{entry.date ? formatDate(entry.date) : monthLabel(entry.mois)}</TableCell>
                  <TableCell>{entry.nature}</TableCell>
                  <TableCell className="font-medium">{entry.beneficiaire || "—"}</TableCell>
                  <TableCell className="max-w-72 truncate text-muted-foreground">{entry.libelle}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    <HrAmountDetail entry={entry} beneficiaries={data.beneficiaries} today={today} />
                  </TableCell>
                  <TableCell className="text-xs">
                    {entry.mode === "CHEQUE" ? `Chèque ${entry.cheque}` : entry.mode === "VIRMT" ? "Virement" : ""}
                    {entry.banque ? `, ${entry.banque}` : ""}
                  </TableCell>
                  <TableCell className="text-xs">
                    <BankBadge info={entry.releve} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{entry.par}</TableCell>
                  {data.canEdit ? (
                    <TableCell className="text-right">
                      <HrEntryDialog
                        entry={entry}
                        beneficiaries={data.beneficiaries}
                        today={today}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {data.totalCount > data.entries.length ? <p className="p-3 text-sm text-muted-foreground">Les {data.entries.length} plus récentes sont affichées : affinez les filtres pour voir les autres.</p> : null}
        </div>
      )}
    </>
  );
}
