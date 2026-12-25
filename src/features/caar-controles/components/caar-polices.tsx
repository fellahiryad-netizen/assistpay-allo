"use client";

import { useCallback, useEffect, useState } from "react";
import { caarPolicesAction } from "@/app/actions/caar-polices-actions";
import { Notice } from "@/components/common/notice";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CAAR_STATUT_LABELS, caarMoisLabel, caarSuccLabel, type CaarPoliceRow, type CaarPolicesView } from "@/features/caar-controles/services/caar-polices";
import { CAAR_SUCCURSALES } from "@/features/caar-regul/services/caar-regul-engine";
import { f0, fm } from "@/features/regul/components/regul-format";
import { cn } from "@/utils/cn";
import { withBasePath } from "@/lib/base-path";

const MAX_ROWS = 200;
const selectClass = "h-9 rounded-md border bg-background px-2 text-sm";

function PoliceTable({ title, rows, showStatut }: Readonly<{ title: string; rows: CaarPoliceRow[]; showStatut: boolean }>): React.JSX.Element {
  const th = "px-2 py-1.5 text-left text-xs font-semibold";
  return (
    <details className="rounded-lg border bg-card" open={rows.length > 0 && rows.length <= 30}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
        {title} <span className="font-normal text-muted-foreground">({f0(rows.length)})</span>
      </summary>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="bg-muted/50">
                <th className={th}>Agence</th>
                <th className={th}>Mois</th>
                <th className={th}>Police</th>
                <th className={th}>Immatriculation</th>
                <th className={th}>Formule</th>
                <th className={cn(th, "text-right")}>Part ALLO</th>
                {showStatut ? <th className={th}>Statut</th> : null}
                <th className={th}>Annulée</th>
                <th className={th}>Sinistre</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, MAX_ROWS).map((x) => (
                <tr key={`${x.ym}|${x.agence}|${x.police}|${x.immat}|${x.source}`} className="border-t">
                  <td className="px-2 py-1">{x.agence}</td>
                  <td className="px-2 py-1">{caarMoisLabel(x.ym)}</td>
                  <td className="px-2 py-1">{x.police}</td>
                  <td className="px-2 py-1">{x.immat}</td>
                  <td className="px-2 py-1">{x.formule}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{fm(x.allo)}</td>
                  {showStatut ? (
                    <td className="px-2 py-1">
                      {x.statut ? CAAR_STATUT_LABELS[x.statut] : ""}
                      {x.reapparition.length ? ` (${x.reapparition.map(caarMoisLabel).join(", ")}, ${x.reapparitionSource === "regul" ? "régul" : "avance"})` : ""}
                      {x.remarque ? ` : ${x.remarque}` : ""}
                    </td>
                  ) : null}
                  <td className="px-2 py-1">{x.annulee ? "Oui" : "Non"}</td>
                  <td className="px-2 py-1">{x.sinistre === null ? "n/c" : x.sinistre ? "Oui" : "Non"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > MAX_ROWS ? <p className="px-3 py-2 text-xs text-muted-foreground">{f0(MAX_ROWS)} premières lignes affichées sur {f0(rows.length)} : l&apos;export Excel contient la liste complète.</p> : null}
        </div>
      ) : (
        <p className="px-3 pb-3 text-sm text-muted-foreground">Aucune police.</p>
      )}
    </details>
  );
}

/** Onglet « Polices non retrouvées » de CAAR Régul 10 % : filtres, compteurs, ventilation succursale puis agence, listes (annulées, sinistre) et export Excel. */
export function CaarPolices({ canExport, refreshKey }: Readonly<{ canExport: boolean; refreshKey: number }>): React.JSX.Element {
  const [f, setF] = useState({ succ: "", agence: "", statut: "", ym: "" });
  const [applied, setApplied] = useState(f);
  const [view, setView] = useState<CaarPolicesView | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (q: typeof f): Promise<void> => {
    setLoading(true);
    const res = await caarPolicesAction({ succ: q.succ, agence: q.agence, statut: q.statut, ym: q.ym ? Number(q.ym) : null });
    if (res.success) {
      setView(res.data);
      setError("");
    } else setError(res.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(applied);
  }, [applied, refreshKey, load]);

  const blocks = view?.blocks ?? [];
  const sum = (g: (b: (typeof blocks)[number]) => number): number => blocks.reduce((a, b) => a + g(b), 0);
  const counters: Array<[string, number]> = [
    ["Polices de l'avance absentes de la régul", sum((b) => b.result.absentes.length)],
    ["dont reportées", sum((b) => b.result.absentes.filter((x) => x.statut === "REPORTEE").length)],
    ["dont reportées probables", sum((b) => b.result.absentes.filter((x) => x.statut === "REPORTEE_PROBABLE").length)],
    ["dont annulées", sum((b) => b.result.absentes.filter((x) => x.statut === "ANNULEE").length)],
    ["dont introuvables", sum((b) => b.result.absentes.filter((x) => x.statut === "INTROUVABLE").length)],
    ["Polices annulées", sum((b) => b.result.annulees.length)],
    ["Polices avec sinistre", sum((b) => b.result.sinistrees.length)],
    ["Annulées + sinistre", sum((b) => b.result.annuleesSinistre.length)],
  ];
  const exportHref = `/api/caar-regul/polices?${new URLSearchParams(Object.entries(applied).filter(([, v]) => v)).toString()}`;
  const months = [...new Set(blocks.flatMap((b) => b.result.moisRegul))].sort((a, b) => a - b);

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <h3 className="mb-1 font-semibold">Polices non retrouvées</h3>
        <p className="mb-3 text-sm text-muted-foreground">
          Polices du consolidé « avance 90 % » qui ne se retrouvent pas dans la régularisation 10 % du même mois : reportées sur un autre mois, annulées, ou introuvables sans explication. Le contrôle utilise les fichiers de régularisation conservés lors de « Enregistrer dans le suivi ».
        </p>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setApplied(f); }}>
          <label className="flex flex-col gap-1 text-sm">
            Succursale
            <select value={f.succ} onChange={(e) => setF({ ...f, succ: e.target.value })} className={selectClass}>
              <option value="">Toutes</option>
              {CAAR_SUCCURSALES.map((s) => (
                <option key={s} value={s}>{caarSuccLabel(s)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Code agence
            <input value={f.agence} onChange={(e) => setF({ ...f, agence: e.target.value })} className={cn(selectClass, "w-28")} placeholder="Toutes" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Statut
            <select value={f.statut} onChange={(e) => setF({ ...f, statut: e.target.value })} className={selectClass}>
              <option value="">Tous</option>
              <option value="REPORTEE">Reportée</option>
              <option value="REPORTEE_PROBABLE">Reportée probable</option>
              <option value="ANNULEE">Annulée</option>
              <option value="INTROUVABLE">Introuvable</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Mois
            <select value={f.ym} onChange={(e) => setF({ ...f, ym: e.target.value })} className={selectClass}>
              <option value="">Tous</option>
              {months.map((m) => (
                <option key={m} value={m}>{caarMoisLabel(m)}</option>
              ))}
            </select>
          </label>
          <button type="submit" className={buttonVariants({ variant: "default" })}>Filtrer</button>
          {canExport && blocks.length ? <a href={withBasePath(exportHref)} className={buttonVariants({ variant: "outline" })}>Exporter en Excel</a> : null}
        </form>
      </Card>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {loading && !view ? <p className="text-sm text-muted-foreground">Chargement…</p> : null}
      {applied.statut ? <Notice tone="info">Le filtre « statut » ne s&apos;applique qu&apos;à la liste des polices non retrouvées : les polices annulées, avec sinistre et annulées + sinistre ne dépendent pas du statut choisi.</Notice> : null}
      {view && !view.sinLoaded ? <Notice tone="warning">Base activité non chargée : les colonnes et listes « sinistre » sont vides ou non renseignées.</Notice> : null}
      {view?.sansRegul.length ? (
        <Notice tone="info">{view.sansRegul.map((s) => `${caarSuccLabel(s)} : aucune régularisation conservée. Faites « Enregistrer dans le suivi » après avoir déposé les fichiers du mois pour obtenir ce contrôle.`).join(" ")}</Notice>
      ) : null}
      {blocks.map((b) =>
        b.result.moisSansRegul.length ? (
          <Notice key={`m-${b.result.succ}`} tone="warning">
            {caarSuccLabel(b.result.succ)} : rechargez le fichier de régularisation de {b.result.moisSansRegul.map((m) => caarMoisLabel(m).toLowerCase()).join(", ")} pour obtenir ce contrôle.
          </Notice>
        ) : null,
      )}
      {blocks.length ? (
        <>
          <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {counters.map(([label, n]) => (
              <div key={label} className="rounded-lg border bg-card p-3">
                <span className="block text-lg font-semibold tabular-nums">{f0(n)}</span>
                <span className="text-xs text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
          {blocks.map((b) => (
            <Card key={b.result.succ} className="p-4">
              <h4 className="mb-2 font-semibold">
                {caarSuccLabel(b.result.succ)}
                <span className="ml-2 text-xs font-normal text-muted-foreground">régul conservée : {b.result.moisRegul.map((m) => caarMoisLabel(m).toLowerCase()).join(", ")}</span>
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-sm">
                  <thead>
                    <tr className="bg-muted/50 text-xs">
                      <th className="px-2 py-1.5 text-left">Agence</th>
                      {["Absentes", "Reportées", "Reportées probables", "Annulées", "Introuvables", "Polices annulées", "Sinistre", "Annulées + sinistre"].map((h) => (
                        <th key={h} className="px-2 py-1.5 text-right">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.agences.map((a) => (
                      <tr key={a.agence} className="border-t">
                        <td className="px-2 py-1">{a.agence}</td>
                        {[a.absentes, a.reportees, a.reporteesProbables, a.annulees, a.introuvables, a.annuleesTotal, a.sinistrees, a.annuleesSinistre].map((n, i) => (
                          <td key={i} className="px-2 py-1 text-right tabular-nums">{n}</td>
                        ))}
                      </tr>
                    ))}
                    <tr className="border-t font-semibold">
                      <td className="px-2 py-1">Total</td>
                      {([(a) => a.absentes, (a) => a.reportees, (a) => a.reporteesProbables, (a) => a.annulees, (a) => a.introuvables, (a) => a.annuleesTotal, (a) => a.sinistrees, (a) => a.annuleesSinistre] as Array<(a: (typeof b.agences)[number]) => number>).map((pick, i) => (
                        <td key={i} className="px-2 py-1 text-right tabular-nums">{b.agences.reduce((n, a) => n + pick(a), 0)}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-col gap-2">
                <PoliceTable title="Non retrouvées dans la régularisation" rows={b.result.absentes} showStatut />
                <PoliceTable title="Polices annulées" rows={b.result.annulees} showStatut={false} />
                <PoliceTable title="Polices avec sinistre" rows={b.result.sinistrees} showStatut={false} />
                <PoliceTable title="Annulées avec sinistre" rows={b.result.annuleesSinistre} showStatut={false} />
              </div>
            </Card>
          ))}
        </>
      ) : null}
    </div>
  );
}
