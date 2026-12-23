import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AvoirRetenueRow } from "@/features/payment-requests/services/avoir-retenue-service";
import { formatDA, formatDate } from "@/utils/format";

const STATUT: Record<AvoirRetenueRow["statut"], string> = { a_envoyer: "À envoyer", envoye: "Envoyé", signe: "Signé reçu" };

/** Avoirs établis par les prestataires à la suite d'une retenue sur leur demande de paiement (créés automatiquement avec la retenue). */
export function AvoirRetenueList({ items }: Readonly<{ items: AvoirRetenueRow[] }>): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-4 sm:pt-5">
        <div>
          <h2 className="text-base font-semibold">Avoirs des prestataires (retenues)</h2>
          <p className="text-sm text-muted-foreground">Créés automatiquement avec la retenue d&apos;une demande de paiement. Le prestataire les établit et les signe ; l&apos;impression se débloque quand son adresse, son RC et son NIF sont renseignés.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-2">Avoir</th>
                <th className="p-2">Prestataire</th>
                <th className="p-2">Demande</th>
                <th className="p-2">Créé le</th>
                <th className="p-2 text-right">Montant</th>
                <th className="p-2">Suivi</th>
                <th className="p-2">Versions</th>
                <th className="p-2">Visualisation et impression</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b">
                  <td className="p-2 font-medium">{item.num}</td>
                  <td className="p-2">{item.prestataire}</td>
                  <td className="p-2">
                    <Link href={`/demandes/${item.id}`} className="underline">
                      {item.demande}
                    </Link>
                  </td>
                  <td className="p-2">{item.creeLe ? formatDate(item.creeLe) : ""}</td>
                  <td className="p-2 text-right tabular-nums">{formatDA(item.total)}</td>
                  <td className="p-2">{item.annule ? <Badge variant="muted">Annulé (retenue retirée)</Badge> : <Badge variant={item.statut === "signe" ? "success" : item.statut === "envoye" ? "default" : "warning"}>{STATUT[item.statut]}</Badge>}</td>
                  <td className="p-2">{item.versions > 0 ? item.versions : ""}</td>
                  <td className="p-2">
                    {item.annule ? null : item.manquant.length === 0 ? (
                      <span className="flex gap-3">
                        <Link href={`/imprimer/avoir-retenue?id=${item.id}`} target="_blank" className="font-medium underline">
                          Visualiser
                        </Link>
                        <Link href={`/imprimer/avoir-retenue?id=${item.id}&auto=1`} target="_blank" className="font-medium underline">
                          Imprimer
                        </Link>
                      </span>
                    ) : (
                      <Link href={`/demandes/${item.id}`} className="text-muted-foreground underline">
                        Bloquée : {item.manquant.join(", ")}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
