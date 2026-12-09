import { storeRegulFileAction } from "@/app/actions/regul-file-actions";

/**
 * Envoie au CRM les fichiers de production d'une régularisation (un envoi par fichier, pour rester sous la limite de taille).
 * Renvoie une phrase prête à afficher : nombre de fichiers conservés et, le cas échéant, ceux qui n'ont pas pu l'être.
 */
export async function keepRegulFiles(input: { produit: "CAAT" | "CAAR"; succursale: string; periode: string; files: File[] }): Promise<string> {
  let saved = 0;
  let already = 0;
  const problems: string[] = [];
  for (const file of input.files) {
    if (file.size > 3_500_000) {
      problems.push(`« ${file.name} » dépasse 3,5 Mo (non conservé)`);
      continue;
    }
    const form = new FormData();
    form.set("produit", input.produit);
    form.set("succursale", input.succursale);
    form.set("periode", input.periode);
    form.set("file", file, file.name);
    try {
      const res = await storeRegulFileAction(form);
      if (!res.success) problems.push(res.error);
      else if (res.data.saved) saved += 1;
      else already += 1;
    } catch {
      problems.push(`« ${file.name} » n'a pas pu être envoyé`);
    }
  }
  const parts: string[] = [];
  if (saved) parts.push(`${saved} fichier(s) conservé(s) dans l'onglet « Fichiers conservés »`);
  if (already) parts.push(`${already} déjà conservé(s)`);
  if (problems.length) parts.push(`à noter : ${problems.join(" ; ")}`);
  return parts.length ? `${parts.join(", ")}.` : "";
}

/** Préfixe de la période des extractions Excel générées par le CRM (les distingue des fichiers de production déposés). */
export const EXTRACTION_PREFIX = "Extraction · ";

/**
 * Conserve l'extraction Excel que le CRM vient de générer (régul 10 %), pour la retélécharger plus tard.
 * Renvoie une phrase prête à afficher (vide si rien à signaler).
 */
export async function keepExtraction(input: { produit: "CAAT" | "CAAR"; succursale: string; periode: string; name: string; bytes: Uint8Array }): Promise<string> {
  const file = new File([input.bytes as BlobPart], input.name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const note = await keepRegulFiles({ produit: input.produit, succursale: input.succursale, periode: `${EXTRACTION_PREFIX}${input.periode}`, files: [file] });
  if (note.startsWith("1 fichier(s) conservé(s)")) return "Extraction conservée dans l'onglet « Fichiers conservés ».";
  if (note.startsWith("1 déjà conservé(s)")) return "Cette extraction est déjà conservée (fichier identique).";
  return note;
}
