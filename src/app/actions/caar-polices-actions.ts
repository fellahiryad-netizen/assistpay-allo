"use server";

import { z } from "zod";
import { runAction } from "@/app/actions/action-helpers";
import type { CaarFichier, CaarPolicesView } from "@/features/caar-controles/services/caar-polices";
import { parseCaarPolicesQuery } from "@/features/caar-controles/services/caar-polices-query";
import { caarPolices, saveCaarFichiers, type CaarFichiersSaved } from "@/features/caar-controles/services/caar-polices-store";
import type { ActionResult } from "@/types";

const fichierSchema = z.object({
  succ: z.string().max(20),
  ym: z.number().int().min(202001).max(209912),
  maj: z.string().max(40),
  fichiers: z.array(z.string().max(200)).max(200),
  formules: z.array(z.string().max(100)).max(500),
  rows: z.array(z.tuple([z.string().max(20), z.string().max(80), z.string().max(80), z.number().int(), z.number().finite(), z.union([z.literal(0), z.literal(1), z.literal(2)]), z.number().int()])).max(20000),
});

/** Conserve les polices du fichier de régularisation d'un mois (lots de 15 000 lignes ; `suite` : lot suivant du même chargement). */
export async function saveCaarFichierAction(input: { fichier: CaarFichier; suite: boolean }): Promise<ActionResult<CaarFichiersSaved>> {
  return runAction(z.object({ fichier: fichierSchema, suite: z.boolean() }), input, (actor, d) => saveCaarFichiers(actor, [d.fichier as CaarFichier], { suite: d.suite }));
}

/** Polices non retrouvées, annulées et avec sinistre de CAAR (filtres : succ, agence, statut, ym). */
export async function caarPolicesAction(input: { succ: string; agence: string; statut: string; ym: number | null }): Promise<ActionResult<CaarPolicesView>> {
  return runAction(z.object({ succ: z.string(), agence: z.string(), statut: z.string(), ym: z.number().nullable() }), input, (actor, d) => caarPolices(actor, parseCaarPolicesQuery({ succ: d.succ, agence: d.agence, statut: d.statut, ym: d.ym ? String(d.ym) : "" })));
}
