import Link from "next/link";
import { Download } from "lucide-react";
import { StateMessage } from "@/components/common/state-message";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PartnerHistory } from "@/features/bdg/services/partner-history";
import { formatDA, formatDate } from "@/utils/format";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"] as const;

/** « 2026-03 » → « mars 2026 ». */
function monthLabel(value: string): string {
  const [year, month] = value.split("-");
  const name = MOIS[Number(month) - 1];
  return name ? `${name} ${year}` : value;
}

/** Octets → « 85 Ko ». */
const sizeLabel = (size: number): string => `${Math.max(1, Math.round(size / 1024))} Ko`;

/**
 * Historique partenaire : les fichiers Excel établis pour GAM (détail HT, TVA, TTC régénéré depuis les factures)
 * et pour la CAAT (états par agence, gardés mois par mois).
 */
export function PartnerHistoryPanel({ history }: Readonly<{ history: PartnerHistory }>): React.JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="mb-1 text-base font-semibold">GAM – détail des factures globales</h2>
        <p className="mb-2 text-sm text-muted-foreground">Le fichier Excel (HT, TVA 19 % et TTC par ligne) est refait à la demande à partir des factures établies.</p>
        {history.gam.length === 0 ? (
          <StateMessage kind="empty" title="Aucune facture GAM établie" />
        ) : (
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Période</TableHead>
                  <TableHead>Conventionnelle</TableHead>
                  <TableHead>Takaful</TableHead>
                  <TableHead className="text-right">Excel</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.gam.map((item) => {
                  const query = [item.conv ? `conv=${encodeURIComponent(item.conv.id)}` : "", item.takaful ? `takaful=${encodeURIComponent(item.takaful.id)}` : ""].filter(Boolean).join("&");
                  return (
                    <TableRow key={item.periode}>
                      <TableCell className="font-medium">{item.periode}</TableCell>
                      <TableCell>
                        {item.conv ? (
                          <Link href={`/facturation/${item.conv.id}`} className="hover:underline">
                            {item.conv.num} · TTC {formatDA(item.conv.ttc)}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        {item.takaful ? (
                          <Link href={`/facturation/${item.takaful.id}`} className="hover:underline">
                            {item.takaful.num} · TTC {formatDA(item.takaful.ttc)}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <a href={`/api/bdg/gam-detail?${query}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                          <Download />
                          Télécharger
                        </a>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-1 text-base font-semibold">CAAT – factures par succursale, mois par mois</h2>
        <p className="mb-2 text-sm text-muted-foreground">L&apos;Excel du mois (récapitulatif et une feuille par succursale, débours et frais) est refait à la demande à partir des factures établies.</p>
        {history.caatFactures.length === 0 ? (
          <StateMessage kind="empty" title="Aucune facture BDG CAAT établie" />
        ) : (
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Période</TableHead>
                  <TableHead>Succursales</TableHead>
                  <TableHead className="text-right">Excel</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.caatFactures.map((month) => (
                  <TableRow key={month.periode}>
                    <TableCell className="font-medium">{month.periode}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {month.items.map((item) => (
                          <a key={item.id} href={`/api/bdg/caat-detail?ids=${encodeURIComponent(item.id)}`} className="text-sm hover:underline" title={`${item.num}${item.num2 ? ` / ${item.num2}` : ""}`}>
                            {item.succ || "—"}
                          </a>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <a href={`/api/bdg/caat-detail?ids=${month.items.map((item) => encodeURIComponent(item.id)).join(",")}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                        <Download />
                        Tout le mois
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-1 text-base font-semibold">CAAT – états par agence conservés</h2>
        <p className="mb-2 text-sm text-muted-foreground">Chaque fois que l&apos;Excel de tous les états est exporté (BDG, États par agence), une copie est conservée ici.</p>
        {history.caat.length === 0 ? (
          <StateMessage kind="empty" title="Aucun fichier CAAT conservé pour l'instant" message="Le prochain Excel « tous les états » exporté apparaîtra ici." />
        ) : (
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mois</TableHead>
                  <TableHead>Fichier</TableHead>
                  <TableHead>Établi le</TableHead>
                  <TableHead>Par</TableHead>
                  <TableHead className="text-right">Excel</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.caat.map((file) => (
                  <TableRow key={file.id}>
                    <TableCell className="font-medium">{monthLabel(file.mois)}</TableCell>
                    <TableCell>
                      {file.libelle}
                      <span className="block text-xs text-muted-foreground">
                        {file.name} · {sizeLabel(file.size)}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(file.createdAt.slice(0, 10))}</TableCell>
                    <TableCell>{file.uploadedBy || "—"}</TableCell>
                    <TableCell className="text-right">
                      <a href={`/api/bdg/historique/${file.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                        <Download />
                        Télécharger
                      </a>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
