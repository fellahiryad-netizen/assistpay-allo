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
