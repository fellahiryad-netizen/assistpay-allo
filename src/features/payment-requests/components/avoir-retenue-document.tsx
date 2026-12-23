import { ISSUER } from "@/features/billing/config";
import type { AvoirRetenueData } from "@/features/payment-requests/lib/avoir-retenue";
import { amountInWords } from "@/utils/amounts";
import { formatDate } from "@/utils/format";

const money = (value: number): string => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

/**
 * Facture d'avoir que le prestataire établit et signe quand une retenue est appliquée sur sa demande de paiement.
 * Le prestataire en est l'émetteur et Allo Assistance le client : page A4 ordinaire (pas de papier à en-tête Allo), pré-remplie
 * avec le numéro et les coordonnées fiscales enregistrés ; il n'a plus qu'à dater, signer et mettre son cachet. Noir et blanc, tout en gras.
 */
export function AvoirRetenueDocument({ data }: Readonly<{ data: AvoirRetenueData }>): React.JSX.Element {
  return (
    <section className="mx-auto w-[210mm] max-w-full bg-white px-[14mm] pb-[14mm] pt-[14mm] font-bold text-black print:w-auto print:px-[14mm] print:pt-[6mm]" style={{ color: "#000" }}>
      <header className="mb-6 flex items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-extrabold uppercase">Facture d&apos;avoir</h1>
          <p className="text-lg font-extrabold">N° {data.num}</p>
        </div>
        <p className="text-right text-sm font-extrabold">Fait à ……………………, le {data.date ? formatDate(data.date) : "……………………"}</p>
      </header>
      <div className="mb-5 flex gap-4">
        <div className="flex-1 border-2 border-black p-3">
          <h4 className="mb-1 text-sm font-extrabold uppercase">Émetteur (le prestataire)</h4>
          <p className="text-base font-extrabold">{data.prestataire}</p>
          <p className="text-xs font-bold">Adresse : {data.fiscal.adresse}</p>
          {data.fiscal.tel ? <p className="text-xs font-bold">Téléphone : {data.fiscal.tel}</p> : null}
          <p className="text-xs font-bold">RC : {data.fiscal.rc}</p>
          <p className="text-xs font-bold">NIF : {data.fiscal.nif}</p>
          {data.fiscal.ai ? <p className="text-xs font-bold">Art. d&apos;imposition : {data.fiscal.ai}</p> : null}
        </div>
        <div className="flex-1 border-2 border-black p-3">
          <h4 className="mb-1 text-sm font-extrabold uppercase">Client</h4>
          <p className="text-base font-extrabold">{ISSUER.nom}</p>
          <p className="text-xs font-bold">Adresse : {ISSUER.adresse}</p>
          <p className="text-xs font-bold">Téléphone : {ISSUER.tel}</p>
          <p className="text-xs font-bold">RC : {ISSUER.rc}</p>
          <p className="text-xs font-bold">NIF : {ISSUER.nif}</p>
          <p className="text-xs font-bold">NIS : {ISSUER.nis}</p>
        </div>
      </div>
      <div className="mb-5 border-2 border-black p-3 text-sm font-bold">
        <p className="font-extrabold">Avoir sur les sommes perçues à tort, déduites de la demande de paiement n° {data.demande} d&apos;{ISSUER.nom}</p>
        {data.motif ? <p>Motif : {data.motif}</p> : null}
      </div>
      <table className="mb-4 w-full border-collapse border-2 border-black text-sm font-bold">
        <thead>
          <tr className="border-b-2 border-black">
            <th className="border-r-2 border-black p-2 text-left font-extrabold">Dossier</th>
            <th className="border-r-2 border-black p-2 text-left font-extrabold">Facture d&apos;origine</th>
            <th className="border-r-2 border-black p-2 text-left font-extrabold">Date</th>
            <th className="p-2 text-right font-extrabold">Montant (DA)</th>
          </tr>
        </thead>
        <tbody>
          {data.lignes.map((line, index) => (
            <tr key={index} className="border-b border-black">
              <td className="border-r-2 border-black p-2">{line.dossier}</td>
              <td className="border-r-2 border-black p-2">{line.facture}</td>
              <td className="border-r-2 border-black p-2">{line.date ? formatDate(line.date) : ""}</td>
              <td className="p-2 text-right tabular-nums">{money(line.montant)}</td>
            </tr>
          ))}
          {data.masquees > 0 ? (
            <tr className="border-b border-black">
              <td colSpan={4} className="p-2">
                et {data.masquees} autre{data.masquees > 1 ? "s" : ""} dossier{data.masquees > 1 ? "s" : ""} (voir le détail joint)
              </td>
            </tr>
          ) : null}
          <tr className="border-b-2 border-black text-base font-extrabold">
            <td colSpan={3} className="border-r-2 border-black p-2">
              Total de l&apos;avoir
            </td>
            <td className="p-2 text-right tabular-nums">{money(data.total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mb-4 ml-auto w-80 border-2 border-black p-3 text-sm font-bold">
        <p className="flex justify-between">
          <span>Montant brut de la demande</span>
          <span className="tabular-nums">{money(data.brut)} DA</span>
        </p>
        <p className="flex justify-between">
          <span>Avoir (retenue)</span>
          <span className="tabular-nums">−{money(data.total)} DA</span>
        </p>
        <p className="flex justify-between text-base font-extrabold">
          <span>Net à payer</span>
          <span className="tabular-nums">{money(data.net)} DA</span>
        </p>
      </div>
      <p className="mb-2 text-sm font-extrabold">Arrêté le présent avoir à la somme de : {amountInWords(data.total)}.</p>
      <p className="mb-2 text-sm font-bold">Le présent avoir est établi parce que ces sommes ont été perçues à tort ; il est déduit du règlement de la demande de paiement n° {data.demande}.</p>
      <div className="mt-10 flex justify-end text-sm font-extrabold">
        <div className="h-28 w-72 border-2 border-black p-2">Cachet et signature du prestataire</div>
      </div>
    </section>
  );
}
