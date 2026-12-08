import { ISSUER } from "@/features/billing/config";
import { MODE_LABELS, type InvoiceDTO } from "@/features/invoices/types";
import { amountInWords } from "@/utils/amounts";
import { formatDA, formatDate } from "@/utils/format";

/** Propriétés de la feuille récapitulative d'une facture partenaire. */
export interface InvoiceRecapSheetProps {
  invoice: InvoiceDTO;
}

/**
 * Récapitulatif imprimable d'une facture partenaire, établi à partir de la ligne du suivi (pour les factures dont le document d'origine n'est pas conservé).
 * Papier à en-tête (mêmes marges que les factures), tout en noir et en gras, aucun fond. Seules les données du suivi sont imprimées : rien n'est déduit ni recalculé.
 */
export function InvoiceRecapSheet({ invoice }: Readonly<InvoiceRecapSheetProps>): React.JSX.Element {
  const reglee = invoice.status === "REGLE";
  const lines: Array<[string, string]> = [["Désignation", invoice.libelle || invoice.categorie || "—"]];
  if (invoice.periode) lines.push(["Période", invoice.periode]);
  if (invoice.succursaleNom) lines.push(["Succursale", invoice.succursaleNom]);
  return (
    <table className="fx-wrap">
      <thead>
        <tr>
          <td>
            <div className="fx-sp-top" />
          </td>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <div className="bd-sheet" style={{ fontWeight: 700, color: "#000" }}>
              <p className="bd-date">
                {ISSUER.ville}, le {formatDate(invoice.dateFacture ?? invoice.dateOperation) || "—"}
              </p>
              <p className="bd-dup">COPIE — RÉCAPITULATIF DE FACTURE</p>
              <h1 className="bd-title">FACTURE N° {invoice.numero || "—"}</h1>
              <div className="bd-sender">
                <p>Client : {invoice.tiers || invoice.categorie || "—"}</p>
                {invoice.succursaleNom ? <p>Succursale : {invoice.succursaleNom}</p> : null}
              </div>
              <table className="bd-table">
                <tbody>
                  {lines.map(([label, value]) => (
                    <tr key={label}>
                      <td className="bd-des">{label}</td>
                      <td>{value}</td>
                    </tr>
                  ))}
                  {invoice.debours !== null ? (
                    <tr>
                      <td className="bd-des">Débours</td>
                      <td>{formatDA(invoice.debours)}</td>
                    </tr>
                  ) : null}
                  {invoice.frais !== null ? (
                    <tr>
                      <td className="bd-des">Frais de gestion</td>
                      <td>{formatDA(invoice.frais)}</td>
                    </tr>
                  ) : null}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="bd-des">MONTANT TTC</td>
                    <td>{formatDA(invoice.montant)}</td>
                  </tr>
                </tfoot>
              </table>
              <p style={{ margin: "5mm 0" }}>Arrêtée la présente facture à la somme de : {amountInWords(invoice.montant)}</p>
              <p>
                Règlement :{" "}
                {reglee
                  ? `réglée le ${formatDate(invoice.dateOperation) || "—"}${invoice.mode ? ` par ${MODE_LABELS[invoice.mode].toLowerCase()}` : ""}${invoice.cheque ? ` (${invoice.cheque})` : ""}`
                  : invoice.status === "ANNULE"
                    ? (invoice.geste ? "créance abandonnée (geste commercial)" : "facture annulée")
                    : "en attente de règlement"}
              </p>
              <p style={{ marginTop: "8mm", fontSize: "9pt" }}>Copie établie à partir du suivi des factures : elle ne remplace pas la facture d&apos;origine.</p>
            </div>
          </td>
        </tr>
      </tbody>
      <tfoot>
        <tr>
          <td>
            <div className="fx-sp-bot" />
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
