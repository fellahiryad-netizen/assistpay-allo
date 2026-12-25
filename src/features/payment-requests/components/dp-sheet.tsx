import { grossAmount, type Retenue } from "@/features/payment-requests/lib/retenue";
import type { PaymentRequestDTO } from "@/features/payment-requests/types";
import { mentionsRefund } from "@/features/refunds/lib/refunds";
import { amountInWords } from "@/utils/amounts";
import { formatDA, formatDate } from "@/utils/format";
import { withBasePath } from "@/lib/base-path";

/** Contenu affiché sur la fiche. */
export type DpSheetData = Pick<PaymentRequestDTO, "ref" | "date" | "beneficiaire" | "adresse" | "montant" | "nature" | "mode" | "produit" | "pieces"> & { retenue?: Retenue | null };

/** Nombre maximal de dossiers à tort imprimés sur la fiche (au-delà : mention « et n autres »). */
const MAX_RETENUE_LINES = 10;

function Box({ checked }: Readonly<{ checked: boolean }>): React.JSX.Element {
  return <span className="dp-box">{checked ? "X" : ""}</span>;
}

/** Fiche « Demande de paiement » (modèle EURL ALLO ASSISTANCE), prête à imprimer. */
export function DpSheet({ data }: Readonly<{ data: DpSheetData }>): React.JSX.Element {
  const isRefund = mentionsRefund(data.nature);
  const pieces = [...data.pieces.slice(0, 12)];
  // Pas de lignes pointillées vides : seules les pièces réelles sont imprimées (une ligne minimum).
  if (pieces.length === 0) pieces.push("");
  const retenue = data.retenue ?? null;
  const shown = retenue ? retenue.lignes.slice(0, MAX_RETENUE_LINES) : [];
  const hidden = retenue ? Math.max(0, retenue.lignes.length - shown.length) : 0;
  return (
    <div className="dp-sheet">
      <div style={{ display: "flex", alignItems: "center", gap: "6mm" }}>
        <img src={withBasePath("/logo-allo.png")} alt="Allo Assistance" style={{ height: "16mm" }} />
        <div style={{ fontWeight: 700, fontSize: "14pt" }}>EURL ALLO ASSISTANCE</div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: "8mm", borderBottom: "2px solid #000", paddingBottom: "2mm" }}>
        <span style={{ fontSize: "13pt", fontWeight: 700 }}>
          Demande de paiement n° <span style={{ fontSize: "15pt" }}>{data.ref}</span>
        </span>
        <span>{data.date ? formatDate(data.date) : ""}</span>
      </div>
      <div className="dp-row">
        <span className="dp-label">ORDONNATEUR</span>
        <span>DIRECTION GENERALE</span>
      </div>
      <div className="dp-row">
        <span className="dp-label">BENEFICIAIRE</span>
        <span style={{ border: "1px solid #000", padding: "1mm 3mm", fontWeight: 700, flex: 1 }}>{data.beneficiaire}</span>
      </div>
      <div className="dp-row">
        <span className="dp-label">ADRESSE</span>
        <span className="dp-line" style={{ flex: 1 }}>
          {data.adresse}
        </span>
      </div>
      <div className="dp-row">
        <span className="dp-label" style={{ width: "auto" }}>
          MONTANT EN CHIFFRES ET EN LETTRES
        </span>
        <span style={{ marginLeft: "auto", border: "1px solid #000", padding: "1mm 3mm", fontWeight: 700 }}>{formatDA(data.montant)}</span>
      </div>
      <p style={{ marginTop: "3mm", fontWeight: 700, textTransform: "uppercase" }}>{amountInWords(data.montant)}</p>
      {retenue ? (
        <div style={{ marginTop: "3mm", border: "1px solid #000", padding: "2mm 3mm", fontWeight: 700, fontSize: "9.5pt" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Montant brut</span>
            <span>{formatDA(grossAmount(data.montant, retenue))}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Retenue : dossiers payés à tort ({retenue.lignes.length})</span>
            <span>- {formatDA(retenue.total)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #000", marginTop: "1mm", paddingTop: "1mm" }}>
            <span>Net à payer</span>
            <span>{formatDA(data.montant)}</span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "2mm" }}>
            <thead>
              <tr style={{ textAlign: "left" }}>
                <th style={{ borderBottom: "1px solid #000", padding: "0.5mm 0" }}>Dossier</th>
                <th style={{ borderBottom: "1px solid #000", padding: "0.5mm 0" }}>Facture d&apos;origine</th>
                <th style={{ borderBottom: "1px solid #000", padding: "0.5mm 0" }}>Date</th>
                <th style={{ borderBottom: "1px solid #000", padding: "0.5mm 0", textAlign: "right" }}>Montant versé à tort</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((line, index) => (
                <tr key={index}>
                  <td style={{ padding: "0.5mm 0" }}>{line.dossier}</td>
                  <td style={{ padding: "0.5mm 0" }}>{line.facture}</td>
                  <td style={{ padding: "0.5mm 0" }}>{line.date ? formatDate(line.date) : ""}</td>
                  <td style={{ padding: "0.5mm 0", textAlign: "right" }}>{formatDA(line.montant)}</td>
                </tr>
              ))}
              {hidden > 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: "0.5mm 0" }}>
                    et {hidden} autre{hidden > 1 ? "s" : ""} dossier{hidden > 1 ? "s" : ""} (voir le détail joint)
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {retenue.motif ? <p style={{ marginTop: "1.5mm" }}>{retenue.motif}</p> : null}
        </div>
      ) : null}
      <div className="dp-row">
        <span className="dp-label">NATURE DE LA DEPENSE</span>
      </div>
      <p className="dp-line" style={{ fontWeight: 700 }}>
        {data.nature}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", marginTop: "5mm", fontWeight: 700 }}>
        <span>Type de règlement :</span>
        <span>Type de prestataire :</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "auto auto auto auto auto auto", gap: "2mm 4mm", alignItems: "center", marginTop: "2mm", width: "fit-content" }}>
        <span>Virement</span>
        <Box checked={data.mode === "VIRMT"} />
        <span>Assistance routière</span>
        <Box checked={data.produit === "Assistance routière"} />
        <span>Tiers payant</span>
        <Box checked={data.produit === "Tiers payant"} />
        <span>Chèque</span>
        <Box checked={data.mode === "CHEQUE"} />
        <span>BDG</span>
        <Box checked={data.produit === "BDG"} />
        <span>Autre</span>
        <Box checked={data.produit === "Autre" && !isRefund} />
        <span>Remboursement</span>
        <Box checked={isRefund} />
      </div>
      <div className="dp-row">
        <span className="dp-label">PIECES JOINTES</span>
      </div>
      {pieces.map((piece, index) => (
        <p key={index} className="dp-line" style={index === 0 ? { fontWeight: 700 } : undefined}>
          {piece}
        </p>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: "8mm", fontWeight: 700 }}>
        <span>VISA ORDONNATEUR</span>
        <span>VISA DFC</span>
        <span>VISA DG</span>
      </div>
    </div>
  );
}
