import { Fragment } from "react";
import { BDG_FRAIS_DOSSIER, ISSUER, fraisUnitaire, num, presetById, r2, tpaCommission, type BillingColumn, type ComputedRow } from "@/features/billing/config";
import { columnLabel, computeBilling, modelOf } from "@/features/billing/services/billing-calc";
import type { BillingDraft } from "@/features/billing/types";
import { amountInWords } from "@/utils/amounts";
import { formatDate } from "@/utils/format";
import { withBasePath } from "@/lib/base-path";

/** Date d'une ligne de refacturation : « 2026-12-05 » s'imprime « 05/12/2026 », un texte libre reste tel quel. */
export function refactDate(value: string): string {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

const money = (value: number): string => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const integer = (value: number): string => new Intl.NumberFormat("fr-FR").format(value);

/** Frais par dossier à l'impression : la case vide affiche 800 DA (valeur appliquée au calcul), sauf sur une ligne sans dossiers. */
function fraisPuAffiche(row: ComputedRow): string | number {
  const saisi = row.pu;
  if (saisi !== undefined && saisi !== "" && saisi !== "-") return saisi;
  if (row.info || num(row.nb) <= 0) return saisi ?? "";
  return fraisUnitaire({ pu: String(saisi ?? "") }) || BDG_FRAIS_DOSSIER;
}

function cell(col: BillingColumn, row: ComputedRow): string {
  const value = col.k === "pu" ? fraisPuAffiche(row) : row[col.k];
  if (value === undefined || value === "") return "";
  // Un libellé (ligne d'intitulé du tableau, ex. « Quantité ») s'imprime tel quel au lieu d'être converti en 0.
  if (col.t && typeof value === "string" && /[A-Za-zÀ-ÿ]/.test(value)) return value;
  if (col.t === "money") return value === "-" ? "-" : money(num(value));
  if (col.t === "num") return value === "-" || Number.isNaN(num(value)) ? String(value) : integer(num(value));
  return String(value);
}

/** Mode d'impression d'une facture partenaire : avec la charte, ou sur papier à en-tête déjà imprimé (marges réservées). */
export type LetterheadMode = "charte" | "papier";

interface PageProps {
  draft: BillingDraft;
  presetId: string;
  number: string;
  rows: ComputedRow[];
  totals: Array<[string, number, boolean?]>;
  ttc: number;
  /** Absent : présentation d'origine (factures BDG, aperçu à l'écran). */
  entete?: LetterheadMode;
}

function Page({ draft, presetId, number, rows, totals, ttc, entete }: Readonly<PageProps>): React.JSX.Element {
  const preset = presetById(presetId);
  const model = modelOf(preset);
  const refact = preset.m === "refact";
  const tpa = preset.m === "tpa";
  // Facture TPA : trois lignes « description / montant » (sinistre, frais de gestion, commission) au lieu des colonnes de saisie.
  const tpaColumns: BillingColumn[] = [
    { k: "des", l: "DESCRIPTION" },
    { k: "ht", l: "MONTANT", t: "money" },
  ];
  const tpaRate = String(draft.rows.find((row) => String(row.taux ?? "").trim())?.taux ?? "").trim();
  const tpaLines: ComputedRow[] = tpa
    ? [
        { des: "MONTANT DU SINISTRE", ht: r2(draft.rows.reduce((sum, row) => sum + num(row.sin), 0)) },
        { des: "FRAIS DE GESTION DE DOSSIER", ht: r2(draft.rows.reduce((sum, row) => sum + num(row.frais), 0)) },
        { des: `COMMISSION DE DOSSIER (${tpaRate || "0"} % DU MONTANT DU SINISTRE)`, ht: r2(draft.rows.reduce((sum, row) => sum + tpaCommission(row), 0)) },
      ]
    : [];
  const shownRows = tpa ? tpaLines : rows;
  // Refacturation : le n° de dossier et l'observation s'impriment sous la ligne, pas dans des colonnes.
  const columns = tpa ? tpaColumns : refact ? model.cols.filter((col) => col.k !== "dos" && col.k !== "obs") : model.cols;
  const meta: Array<[string, string]> = [
    ["Facture N°", number],
    [`${ISSUER.ville} le`, formatDate(draft.date)],
    [preset.objLbl ?? "Honoraire", draft.objet],
  ];
  if ((preset.succ || refact) && draft.succ) meta.push(["Succursale", draft.succ]);
  if (refact && draft.details.agence?.trim()) meta.push(["Agence N°", draft.details.agence.trim()]);
  if (preset.bc && draft.bc) meta.push(["Bon de commande N°", draft.bc]);
  const perTitle = preset.perTitle ?? (preset.m === "caar" ? "Mois de" : "Période");
  const party = (title: string, data: { nom: string; adresse: string; tel: string; rc: string; nif: string; nis: string; ai?: string }): React.JSX.Element => (
    <div className="fx-box">
      <h4>{title}</h4>
      <div className="nm">{data.nom}</div>
      {(
        [
          ["adresse", "Adresse :"],
          ["tel", "Téléphone :"],
          ["rc", "RC :"],
          ["nif", "NIF :"],
          ["nis", "NIS :"],
          ["ai", "Art. d'imposition :"],
        ] as const
      )
        .filter(([key]) => data[key])
        .map(([key, label]) => (
          <div key={key}>
            <b>{label}</b> {data[key]}
          </div>
        ))}
    </div>
  );
  const details = Object.entries(draft.details).filter(([, value]) => value.trim());
  const sheet = (
    <div className={`fx-page${entete ? ` fx-${entete}` : ""}`}>
      <div className="fx-top fx-head">
        {entete === "papier" ? <div /> : <img className="fx-logo" src={withBasePath("/logo-allo.png")} alt="Allo Assistance" />}
        <div>
          <h1>FACTURE</h1>
          <table className="fx-meta">
            <tbody>
              {meta.map(([label, value]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>
                    <b>{value}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="fx-parties">
        {party("Émetteur", { ...ISSUER, ai: draft.emAi ?? "" })}
        {party("Client", draft.cli)}
      </div>
      {tpa ? (
        <table className="fx-kv">
          <tbody>
            <tr>
              <th colSpan={2}>RENSEIGNEMENT DE CLIENT</th>
            </tr>
            {(
              [
                ["sinistre", "SINISTRE N°"],
                ["nom", "NOM"],
                ["prenom", "PRÉNOM"],
                ["immat", "IMMATRICULATION"],
                ["modele", "VÉHICULE (MODÈLE)"],
              ] as const
            ).map(([key, label]) => (
              <tr key={key}>
                <td>{label}</td>
                <td>
                  <b>{draft.details[key] ?? ""}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {refact ? (
        <div className="fx-per">
          <b>REFACTURATION</b>
          {draft.perTxt ? ` — ${draft.perTxt}` : ""}
        </div>
      ) : null}
      {draft.perTxt && !refact ? (
        <div className="fx-per">
          {perTitle ? <b>{perTitle} </b> : null}
          {draft.perTxt}
          {preset.m === "caar" && draft.succ ? ` — Succursale ${draft.succ}` : ""}
        </div>
      ) : null}
      {/^bdg/.test(preset.m) && draft.succ ? (
        <div className="fx-per">
          <b>SUCCURSALE {draft.succ.toUpperCase()}</b>
        </div>
      ) : null}
      {preset.route && (draft.origine || draft.destination) ? (
        <div className="fx-per">
          <b>Origine :</b> {draft.origine} &nbsp; <b>Destination :</b> {draft.destination}
        </div>
      ) : null}
      {preset.details && details.length ? (
        <table className="fx-kv">
          <tbody>
            <tr>
              <th colSpan={2}>Détails de la prestation</th>
            </tr>
            {details.map(([key, value]) => (
              <tr key={key}>
                <td>{DETAIL_LABELS[key] ?? key}</td>
                <td>
                  <b>{value}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <table className={`fx-t${columns.length + (model.numbered ? 1 : 0) >= 6 ? " wide" : ""}`}>
        <thead>
          <tr>
            {model.numbered ? <th>N°</th> : null}
            {columns.map((col) => (
              <th key={col.k} className={col.t ? "n" : undefined} style={col.w ? { width: col.w } : undefined}>
                {columnLabel(preset, col)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shownRows.map((row, index) => (
            <Fragment key={index}>
              <tr className={row.info ? "info" : undefined}>
                {model.numbered ? <td>{index + 1}</td> : null}
                {columns.map((col) => (
                  <td key={col.k} className={col.t ? "n" : undefined}>
                    {refact && col.k === "dt" ? refactDate(String(row.dt ?? "")) : cell(col, row)}
                  </td>
                ))}
              </tr>
              {refact && (String(row.dos ?? "").trim() || String(row.obs ?? "").trim()) ? (
                <tr className="fx-sub">
                  <td colSpan={columns.length} style={{ textAlign: "left" }}>
                    {String(row.dos ?? "").trim() ? (
                      <>
                        <b>Dossier :</b> {String(row.dos).trim()}
                      </>
                    ) : null}
                    {String(row.dos ?? "").trim() && String(row.obs ?? "").trim() ? " — " : null}
                    {String(row.obs ?? "").trim() ? (
                      <>
                        <b>OBS :</b> {String(row.obs).trim()}
                      </>
                    ) : null}
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
          {model.sumRow ? (
            <tr className="sum">
              {columns.map((col, index) => (
                <td key={col.k} className={col.t ? "n" : undefined}>
                  {index === 0
                    ? "Total général"
                    : col.t === "money" && !col.nosum
                      ? money(r2(rows.reduce((sum, row) => sum + num(row[col.k]), 0)))
                      : col.sum
                        ? integer(rows.reduce((sum, row) => sum + num(row[col.k]), 0))
                        : ""}
                </td>
              ))}
            </tr>
          ) : null}
        </tbody>
      </table>
      {draft.notes ? <div className="fx-notes">{draft.notes}</div> : null}
      <table className="fx-tot">
        <tbody>
          {totals.map(([label, value, strong]) => (
            <tr key={label} className={strong ? "ttc" : undefined}>
              <td>{label}</td>
              <td className="n">{money(value)} DA</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="fx-words">
        La présente facture est arrêtée à la somme de : <b>{amountInWords(ttc)}</b>
      </div>
      <div className="fx-foot">
        <div>
          <b>Règlement par chèque ou virement sur le compte bancaire suivant :</b>
          <br />
          {ISSUER.banque}
          <br />
          RIB : <b>{ISSUER.rib}</b>
          <br />
          <br />
          <b>Conditions de règlement :</b> {ISSUER.conditions}
        </div>
        <div className="fx-sign">Cachet et signature</div>
      </div>
      {entete === "charte" ? (
        <img className="fx-pied" src={withBasePath("/entete/pied.png")} alt="EURL ALLO ASSISTANCE — coordonnées" />
      ) : entete === "papier" ? null : (
        <div className="fx-legal">
          {ISSUER.nom} — {ISSUER.adresse} — RC {ISSUER.rc} — NIF {ISSUER.nif} — NIS {ISSUER.nis}
        </div>
      )}
    </div>
  );
  return withLetterhead(sheet, entete);
}

/**
 * Papier à en-tête : marge de feuille nulle (le navigateur n'imprime alors ni date, ni titre, ni adresse de page) ; la place du logo et des coordonnées
 * est réservée sur chaque page par un en-tête et un pied de tableau, répétés à chaque page. Les autres modes ne changent rien.
 */
function withLetterhead(sheet: React.JSX.Element, entete?: LetterheadMode): React.JSX.Element {
  if (entete !== "papier") return sheet;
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
          <td>{sheet}</td>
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

const DETAIL_LABELS: Readonly<Record<string, string>> = {
  date: "Date et heure d'intervention",
  type: "Type de prestation",
  immat: "Immatriculation du véhicule",
  modele: "Modèle du véhicule",
  lieu: "Lieu de prise en charge",
  dest: "Destination",
};

/**
 * Facture imprimable. Facture BDG « débours + frais » : deux pages (une facture chacune, n° consécutifs).
 * BDG GAM : page de synthèse + annexe détaillée des dossiers.
 */
export function InvoiceDocument({ draft, entete, annexeOnly = false }: Readonly<{ draft: BillingDraft; entete?: LetterheadMode; /** Imprime seulement l'annexe (détail des dossiers), sans la facture. */ annexeOnly?: boolean }>): React.JSX.Element {
  const preset = presetById(draft.preset);
  const { rows, totals } = computeBilling(draft);
  if (preset.m === "bdgpair") {
    const debRows = rows.map((row) => ({ ag: row.ag ?? "", nb: row.nb ?? "", mt: row.mt ?? "" }));
    const fraRows = rows.map((row) => ({ ag: row.ag ?? "", nb: row.nb ?? "", pu: fraisPuAffiche(row), ft: row.ft ?? 0 }));
    const deb = totals.deb ?? { ht: 0, tva: 0, ttc: 0 };
    const fra = totals.fra ?? { ht: 0, tva: 0, ttc: 0 };
    const invoiceTotals = (part: { ht: number; tva: number; ttc: number }): Array<[string, number, boolean?]> => [
      ["TOTAL HT", part.ht],
      ["TVA 19 %", part.tva],
      ["TOTAL TTC", part.ttc, true],
    ];
    return (
      <>
        {draft.bdgType !== "fra" ? <BdgPage draft={draft} presetId="_bdgdeb" number={draft.num} rows={debRows} totals={invoiceTotals(deb)} ttc={deb.ttc} entete={entete} /> : null}
        {draft.bdgType !== "deb" ? <BdgPage draft={draft} presetId="_bdgfra" number={draft.num2} rows={fraRows} totals={invoiceTotals(fra)} ttc={fra.ttc} entete={entete} /> : null}
      </>
    );
  }
  if (preset.m === "bdggam") {
    const lines = rows.filter((row) => String(row.dos ?? "").trim() || num(row.prix));
    const ht = r2(lines.reduce((sum, row) => sum + num(row.prix), 0));
    const tva = r2(ht * 0.19);
    const summary: BillingDraft = { ...draft, preset: "_bdggamsum", notes: [draft.notes, lines.length ? `Détail des ${lines.length} dossiers en annexe.` : ""].filter(Boolean).join("\n") };
    return (
      <>
        <BdgPage
          draft={summary}
          presetId="_bdggamsum"
          number={draft.num}
          rows={[{ nb: String(lines.length), des: "FOURNITURE ET POSE", qte: String(lines.length), ht: String(ht) }]}
          totals={[["TOTAL HT", ht], ["TVA 19 %", tva], ["TOTAL TTC", r2(ht + tva), true]]}
          ttc={r2(ht + tva)}
          entete={entete}
        />
        {withLetterhead(
        <div className={`fx-page${entete ? ` fx-${entete}` : ""}`}>
          <div className="fx-top">
            <div>
              <b style={{ fontSize: 16, color: "#6b1f86" }}>ANNEXE — DÉTAIL DES DOSSIERS</b>
              <br />
              {preset.typ} · Facture N° <b>{draft.num}</b> du {formatDate(draft.date)}
              {draft.perTxt ? ` · ${draft.perTxt}` : ""}
            </div>
          </div>
          <table className="fx-t wide fx-annexe">
            <colgroup>
              {[4, 9, 9, 12, 10, 9, 9, 10.5, 9, 8.5, 10].map((width, index) => (
                <col key={index} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {["N", "N° dossier", "Matricule", "Nom client", "Agence", "Produit", "Date", "N° sinistre", "Prix HT", "TVA 19 %", "Prix TTC"].map((label) => (
                  <th key={label} className={label.endsWith("HT") || label.endsWith("TTC") || label.startsWith("TVA") ? "fx-th-amt" : undefined}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((row, index) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>{row.dos}</td>
                  <td>{row.mat}</td>
                  <td>{row.nom}</td>
                  <td>{row.ag}</td>
                  <td>{row.pres}</td>
                  <td>{row.dt}</td>
                  <td>{row.sin}</td>
                  <td className="n">{money(num(row.prix))}</td>
                  <td className="n">{money(r2(num(row.prix) * 0.19))}</td>
                  <td className="n">{money(r2(num(row.prix) * 1.19))}</td>
                </tr>
              ))}
              <tr className="sum">
                <td colSpan={8}>Total : {lines.length} dossiers (HT, TVA, TTC)</td>
                <td className="n">{money(ht)}</td>
                <td className="n">{money(tva)}</td>
                <td className="n">{money(r2(ht + tva))}</td>
              </tr>
            </tbody>
          </table>
          {entete === "charte" ? <img className="fx-pied" src={withBasePath("/entete/pied.png")} alt="EURL ALLO ASSISTANCE — coordonnées" /> : null}
        </div>,
          entete,
        )}
      </>
    );
  }
  if (preset.m === "refglob" && draft.annexe?.length) {
    const dossiers = draft.annexe;
    const totalHt = r2(dossiers.reduce((sum, item) => sum + item.ht, 0));
    const place = (ville: string, commune: string): string => [ville, commune].filter(Boolean).join(" – ");
    return (
      <>
        {annexeOnly ? null : <Page draft={draft} presetId={draft.preset} number={draft.num} rows={rows} totals={totals.lines} ttc={totals.ttc} entete={entete} />}
        {withLetterhead(
          <div className={`fx-page${entete ? ` fx-${entete}` : ""}`}>
            <div className="fx-top">
              <div>
                <b style={{ fontSize: 16 }}>ANNEXE — DÉTAIL DES DOSSIERS REFACTURÉS</b>
                <br />
                Facture N° <b>{draft.num}</b> du {formatDate(draft.date)}
                {draft.perTxt ? ` · ${draft.perTxt}` : ""}
              </div>
            </div>
            <table className="fx-t wide fx-annexe-p">
              <colgroup>
                {[3.5, 7, 7, 8, 5.5, 8, 9, 9, 13, 13, 8, 4, 9].map((width, index) => (
                  <col key={index} style={{ width: `${width}%` }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {["N", "N° dossier", "Date", "N° police", "Agence", "Immat.", "Assuré", "Nature", "Survenance", "Destination", "Prestation", "KM", "Montant HT"].map((label) => (
                    <th key={label} className={label === "Montant HT" ? "fx-th-amt" : undefined}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dossiers.map((item, index) => (
                  <tr key={item.dos}>
                    <td>{index + 1}</td>
                    <td>{item.dos}</td>
                    <td>{item.dt ? formatDate(item.dt) : ""}</td>
                    <td>{item.pol}</td>
                    <td>{item.ag}</td>
                    <td>{item.mat}</td>
                    <td>{item.nom}</td>
                    <td>{item.nat}</td>
                    <td>{place(item.ws, item.cs)}</td>
                    <td>{place(item.wd, item.cd)}</td>
                    <td>{item.pres}</td>
                    <td className="n">{item.km || ""}</td>
                    <td className="n">{money(item.ht)}</td>
                  </tr>
                ))}
                <tr className="sum">
                  <td colSpan={12}>Total : {dossiers.length} dossiers (HT)</td>
                  <td className="n">{money(totalHt)}</td>
                </tr>
              </tbody>
            </table>
            {entete === "charte" ? <img className="fx-pied" src={withBasePath("/entete/pied.png")} alt="EURL ALLO ASSISTANCE — coordonnées" /> : null}
          </div>,
          entete,
        )}
      </>
    );
  }
  // Toutes les factures, BDG comprises, suivent le mode demandé (charte ou papier à en-tête).
  return <Page draft={draft} presetId={draft.preset} number={draft.num} rows={rows} totals={totals.lines} ttc={totals.ttc} entete={entete} />;
}

/** Page d'une facture BDG (modèles internes « _bdgdeb », « _bdgfra », « _bdggamsum »). */
function BdgPage(props: Readonly<PageProps>): React.JSX.Element {
  return <Page {...props} />;
}
