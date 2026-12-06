import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/features/access/services/access-rules";
import { PageHeader } from "@/components/common/page-header";
import { StateMessage } from "@/components/common/state-message";
import { TabsNav } from "@/components/common/tabs-nav";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CaarBaremeForm } from "@/features/caar/components/caar-bareme-form";
import { CaarImporter } from "@/features/caar/components/caar-importer";
import { CAAR_PRODUCTS } from "@/features/caar/services/caar-engine";
import { getBareme, listProductions } from "@/features/caar/services/caar-service";
import { RESEAU_CAAR, RESEAU_LABELS, reseauSucc } from "@/features/caar/data/reseau";
import { listAjouts } from "@/features/caar/services/caar-reseau";
import { listImpayees } from "@/features/caar/services/caar-impayees";
import { todayIso } from "@/utils/dates";
import { formatDA } from "@/utils/format";

export const metadata: Metadata = { title: "CAAR production" };

/** CAAR : contrôle des fichiers de production des succursales et préparation de la facture. */
export default async function CaarPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const raw = await searchParams;
  const asked = Array.isArray(raw.onglet) ? raw.onglet[0] : raw.onglet;
  const tab = asked === "importer" ? "importer" : asked === "bareme" ? "bareme" : asked === "impayees" ? "impayees" : asked === "reseau" ? "reseau" : "productions";
  const result = await listProductions(user);
  if (!result.success) return <StateMessage kind={result.code === "FORBIDDEN" ? "forbidden" : "error"} title="Production CAAR indisponible" message={result.error} />;
  const { items, canEdit } = result.data;
  const baremeResult = tab === "bareme" ? await getBareme(user) : null;
  const wanted = Array.isArray(raw.succ) ? raw.succ[0] : raw.succ;
  const wantedSucc = wanted ? reseauSucc(wanted) : null;
  const ajouts = tab === "reseau" ? await listAjouts(user) : null;
  const ajoutList = ajouts && ajouts.success ? ajouts.data : [];
  const impayeesResult = tab === "impayees" ? await listImpayees(user) : null;
  const today = todayIso();
  const previousMonth = Number(today.slice(5, 7)) === 1 ? 12 : Number(today.slice(5, 7)) - 1;
  const previousYear = Number(today.slice(5, 7)) === 1 ? Number(today.slice(0, 4)) - 1 : Number(today.slice(0, 4));
  return (
    <>
      <PageHeader title="CAAR production" description="Contrôle des fichiers de production envoyés par les succursales : anomalies, TCD par agence, part ALLO 47 %, avance 90 % et facture." />
      <TabsNav
        tabs={[
          { href: "/caar", label: "Productions contrôlées", active: tab === "productions", count: items.length },
          { href: "/caar?onglet=reseau", label: "Réseau CAAR", active: tab === "reseau", count: RESEAU_CAAR.length },
          { href: "/caar?onglet=impayees", label: "Impayées (suivi des 10 %)", active: tab === "impayees" },
          ...(canEdit ? [{ href: "/caar?onglet=importer", label: "Contrôler un fichier", active: tab === "importer" }] : []),
          ...(can(user, "CAARB") ? [{ href: "/caar?onglet=bareme", label: "⚙ Barème et taux", active: tab === "bareme" }] : []),
        ]}
      />
      {tab === "reseau" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/caar?onglet=reseau" className={buttonVariants({ size: "sm", variant: wantedSucc ? "outline" : "default" })}>
              Toutes
            </Link>
            {(Object.keys(RESEAU_LABELS) as Array<keyof typeof RESEAU_LABELS>).map((key) => (
              <Link key={key} href={`/caar?onglet=reseau&succ=${key}`} className={buttonVariants({ size: "sm", variant: wantedSucc === key ? "default" : "outline" })}>
                {RESEAU_LABELS[key]} ({RESEAU_CAAR.filter((agence) => agence.succ === key).length})
              </Link>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Réseau actualisé (mars 2026). Au contrôle d&apos;un fichier, chaque code agence est comparé à ce réseau : une agence d&apos;une autre succursale ou absente du réseau est signalée.</p>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Succursale</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Directeur / agent</TableHead>
                  <TableHead>Adresse</TableHead>
                  <TableHead>Wilaya</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...ajoutList.map((ajout) => ({ agence: ajout, ajout })), ...RESEAU_CAAR.map((agence) => ({ agence, ajout: null }))].filter((entry) => !wantedSucc || entry.agence.succ === wantedSucc).map(({ agence, ajout }) => (
                  <TableRow key={agence.code}>
                    <TableCell className="font-medium">{agence.code}{ajout ? <Badge variant="accent" className="ml-2">Ajoutée</Badge> : null}</TableCell>
                    <TableCell>{RESEAU_LABELS[agence.succ]}</TableCell>
                    <TableCell>{agence.type === "AGD" ? "Agence directe" : "Agent général agréé"}</TableCell>
                    <TableCell>{agence.directeur}</TableCell>
                    <TableCell className="max-w-80 truncate">{ajout ? `Ajoutée par ${ajout.ajoutePar} le ${ajout.ajouteLe.slice(0, 10).split("-").reverse().join("/")}${ajout.fichier ? ` (fichier ${ajout.fichier})` : ""}` : agence.adresse}</TableCell>
                    <TableCell>{agence.wilaya}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : tab === "impayees" ? (
        impayeesResult && impayeesResult.success ? (
          impayeesResult.data.rows.length === 0 ? (
            <StateMessage kind="empty" title="Aucune police impayée conservée" message="Les polices dont la colonne « SORT » indique IMPAYEE, ou dont la colonne « Prime impayée » est renseignée, sont écartées de l'avance 90 % et conservées ici quand un fichier est contrôlé. Redéposez le fichier d'un mois déjà contrôlé pour les retrouver." />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="max-w-3xl text-sm text-muted-foreground">
                  Polices impayées des fichiers de production : elles ne sont pas dans l&apos;avance 90 %. Elles restent ici jusqu&apos;à ce qu&apos;elles réapparaissent dans un fichier de régularisation (CAAR Régul 10 %).
                </p>
                {can(user, "A_EXPORT", "EDIT") ? (
                  <a href="/api/caar/impayees" className={buttonVariants({ size: "sm", variant: "outline" })}>
                    Exporter en Excel
                  </a>
                ) : null}
              </div>
              <div className="overflow-x-auto rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Succursale</TableHead>
                      <TableHead className="text-right">Polices impayées</TableHead>
                      <TableHead className="text-right">Prime nette</TableHead>
                      <TableHead className="text-right">Retrouvées en régul</TableHead>
                      <TableHead className="text-right">À suivre</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {impayeesResult.data.synthese.map((s) => (
                      <TableRow key={s.succursale}>
                        <TableCell className="font-medium">{s.succursale}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.n}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatDA(s.prime)}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.retrouvees}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{s.n - s.retrouvees}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="overflow-x-auto rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Succursale</TableHead>
                      <TableHead>Période</TableHead>
                      <TableHead>Agence</TableHead>
                      <TableHead>Police</TableHead>
                      <TableHead>Assuré</TableHead>
                      <TableHead>Immatriculation</TableHead>
                      <TableHead className="text-right">Prime nette</TableHead>
                      <TableHead>Régularisation 10 %</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {impayeesResult.data.rows.slice(0, 1000).map((r) => (
                      <TableRow key={`${r.succursale}-${r.annee}-${r.mois}-${r.ligne}`}>
                        <TableCell>{r.succursale}</TableCell>
                        <TableCell className="whitespace-nowrap">{r.periode}</TableCell>
                        <TableCell>{r.agence}</TableCell>
                        <TableCell className="whitespace-nowrap">{r.police}</TableCell>
                        <TableCell>{r.nom}</TableCell>
                        <TableCell className="whitespace-nowrap">{r.immat}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatDA(r.prime)}</TableCell>
                        <TableCell>{r.retrouvee ? <Badge variant="success">Retrouvée en {r.retrouvee}</Badge> : <Badge variant="warning">À suivre</Badge>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {impayeesResult.data.rows.length > 1000 ? <p className="text-xs text-muted-foreground">1 000 premières lignes affichées sur {impayeesResult.data.rows.length} : l&apos;export Excel contient tout.</p> : null}
            </div>
          )
        ) : (
          <StateMessage kind="error" title="Impayées indisponibles" message={impayeesResult && !impayeesResult.success ? impayeesResult.error : "Erreur."} />
        )
      ) : tab === "bareme" ? (
        baremeResult && baremeResult.success ? (
          <CaarBaremeForm initial={baremeResult.data.bareme} canEdit={baremeResult.data.canEdit} products={CAAR_PRODUCTS.map(({ id, label, cg }) => ({ id, label, cg }))} />
        ) : (
          <StateMessage kind="error" title="Barème indisponible" message={baremeResult && !baremeResult.success ? baremeResult.error : "Erreur."} />
        )
      ) : tab === "importer" && canEdit ? (
        <CaarImporter year={previousYear} month={previousMonth} />
      ) : items.length === 0 ? (
        <StateMessage kind="empty" title="Aucune production contrôlée" message="Déposez le fichier de production d'une succursale dans l'onglet « Contrôler un fichier »." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Période</TableHead>
                <TableHead>Succursale</TableHead>
                <TableHead className="text-right">Polices</TableHead>
                <TableHead className="text-right">Prime nette</TableHead>
                <TableHead className="text-right">TTC à facturer</TableHead>
                <TableHead>Anomalies</TableHead>
                <TableHead>Facture</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-nowrap">{item.periodLabel}</TableCell>
                  <TableCell>
                    <Link href={`/caar/${item.id}`} className="font-medium hover:underline">
                      {item.succursale}
                    </Link>
                    <p className="max-w-56 truncate text-xs text-muted-foreground">{item.fichier}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{item.totals.n}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatDA(item.totals.prime)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatDA(item.totals.ttc)}</TableCell>
                  <TableCell>{item.anomalies ? <Badge variant="warning">{item.anomalies}</Badge> : <Badge variant="success">Aucune</Badge>}</TableCell>
                  <TableCell>{item.invoice ? <Badge variant="success">N° {item.invoice.num}</Badge> : <Badge variant="muted">À facturer</Badge>}</TableCell>
                  <TableCell className="text-right">
                    <Link href={`/caar/${item.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                      Ouvrir
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
