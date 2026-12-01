import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DB_REFERENCE_BYTES, formatBytes, percentOf } from "@/features/monitoring/lib/monitoring";
import { getMonitoring } from "@/features/monitoring/services/monitoring-service";
import { formatDateTime } from "@/utils/format";

export const metadata: Metadata = { title: "Monitoring" };
export const dynamic = "force-dynamic";

function Card({ label, value, hint }: Readonly<{ label: string; value: string; hint?: string }>): React.JSX.Element {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Consommation du CRM : base de données, volumes, activité et connexions (administrateurs uniquement ; contrôle dans le service). */
export default async function MonitoringPage(): Promise<React.JSX.Element> {
  const user = await requireUser();
  const result = await getMonitoring(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Page réservée" message={result.error} />;
  const { database, volumes, activity, logins, generatedAt } = result.data;
  const usedPercent = percentOf(database.bytes, DB_REFERENCE_BYTES);
  const peak = Math.max(1, ...activity.daily.map((day) => day.count));
  const biggest = Math.max(1, ...database.tables.map((table) => table.bytes));
  return (
    <>
      <PageHeader title="Monitoring" description={`Consommation du CRM, visible par les administrateurs. Mesuré le ${formatDateTime(generatedAt)}.`} />
      <div className="flex flex-col gap-5">
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Indicateurs">
          <Card label="Taille de la base" value={formatBytes(database.bytes)} hint={`${usedPercent} % du repère de 500 Mo (offre gratuite)`} />
          <Card label="Temps de réponse de la base" value={`${database.latencyMs} ms`} hint="Une requête simple" />
          <Card label="Connexions ouvertes" value={`${database.connections} / ${database.maxConnections || "—"}`} hint="À la base de données" />
          <Card label="Actions aujourd'hui" value={String(activity.today)} hint={`${activity.week} sur 7 jours · ${activity.month} sur 30 jours`} />
        </section>

        <section className="rounded-lg border bg-card p-4" aria-label="Activité sur 30 jours">
          <h2 className="mb-1 text-sm font-semibold">Activité des 30 derniers jours</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Nombre d&apos;actions écrites au journal chaque jour · {activity.exports} export(s) sur la période.
          </p>
          <div className="flex h-32 items-end gap-1" role="img" aria-label="Actions par jour">
            {activity.daily.map((day) => (
              <div key={day.day} className="flex h-full flex-1 flex-col justify-end" title={`${day.day} : ${day.count} action(s)`}>
                <div className="w-full rounded-t bg-primary" style={{ height: `${Math.max(day.count > 0 ? 4 : 1, Math.round((day.count / peak) * 100))}%`, opacity: day.count > 0 ? 1 : 0.25 }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>{activity.daily[0]?.day}</span>
            <span>{activity.daily[activity.daily.length - 1]?.day}</span>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-lg border bg-card" aria-label="Tables les plus volumineuses">
            <h2 className="p-4 pb-2 text-sm font-semibold">Tables les plus volumineuses</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead className="text-right">Lignes</TableHead>
                  <TableHead className="w-40 text-right">Taille</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {database.tables.map((table) => (
                  <TableRow key={table.name}>
                    <TableCell className="font-medium">{table.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{table.rows.toLocaleString("fr-FR")}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="block">{formatBytes(table.bytes)}</span>
                      <span className="mt-1 block h-1 rounded bg-muted">
                        <span className="block h-1 rounded bg-primary" style={{ width: `${percentOf(table.bytes, biggest)}%` }} />
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>

          <section className="rounded-lg border bg-card" aria-label="Volumes">
            <h2 className="p-4 pb-2 text-sm font-semibold">Volumes enregistrés</h2>
            <Table>
              <TableBody>
                {volumes.map((volume) => (
                  <TableRow key={volume.label}>
                    <TableCell>{volume.label}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{volume.count.toLocaleString("fr-FR")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-lg border bg-card" aria-label="Utilisateurs les plus actifs">
            <h2 className="p-4 pb-2 text-sm font-semibold">Utilisateurs les plus actifs (30 jours)</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Utilisateur</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                  <TableHead className="text-right">Dernière action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activity.users.map((row) => (
                  <TableRow key={row.name}>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.actions}</TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">{row.lastAction ? formatDateTime(row.lastAction) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>

          <section className="rounded-lg border bg-card" aria-label="Connexions">
            <h2 className="p-4 pb-2 text-sm font-semibold">
              Connexions · {logins.last24h} sur 24 h · {logins.last7d} sur 7 jours
            </h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Compte</TableHead>
                  <TableHead className="text-right">Dernière connexion</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logins.accounts.map((account) => (
                  <TableRow key={account.email}>
                    <TableCell>
                      <span className="font-medium">{account.name}</span>
                      {!account.active ? <span className="ml-2 text-xs text-muted-foreground">(désactivé)</span> : null}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">{account.lastLoginAt ? formatDateTime(account.lastLoginAt) : "jamais"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        </div>

        <p className="text-xs text-muted-foreground">
          Ces mesures viennent de la base de données et du journal du CRM. La bande passante et les exécutions de l&apos;hébergement (Vercel) et les quotas de l&apos;offre Supabase se consultent sur leurs tableaux de bord respectifs.
        </p>
      </div>
    </>
  );
}
