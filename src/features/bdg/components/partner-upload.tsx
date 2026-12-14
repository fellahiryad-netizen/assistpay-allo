"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import JSZip from "jszip";
import { Upload } from "lucide-react";
import { storePartnerFileAction } from "@/app/actions/partner-file-actions";
import { Notice } from "@/components/common/notice";
import { Button } from "@/components/ui/button";

/** Mois précédent au format AAAA-MM (les états portent en général sur le mois écoulé). */
function lastMonth(): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Succursale lue dans le nom du fichier (« ALGER I.xlsx » → « ALGER I »). */
const succursaleOf = (name: string): string => name.replace(/\.(xlsx|xlsm|xls)$/i, "").replace(/[_]+/g, " ").trim();

/** Fichiers Excel d'un zip, sans les dossiers système ni le fichier de détail GAM (rangé ailleurs). */
async function excelFilesOf(zip: File): Promise<File[]> {
  const archive = await JSZip.loadAsync(await zip.arrayBuffer());
  const out: File[] = [];
  for (const entry of Object.values(archive.files)) {
    const base = entry.name.split("/").pop() ?? "";
    if (entry.dir || entry.name.startsWith("__MACOSX") || base.startsWith("._") || base.startsWith("~$")) continue;
    if (!/\.(xlsx|xlsm|xls)$/i.test(base) || /^GAM/i.test(base)) continue;
    out.push(new File([await entry.async("blob")], base));
  }
  return out;
}

/** Envoi des fichiers Excel des succursales CAAT : un mois, plusieurs fichiers à la fois, la succursale est lue dans le nom du fichier. */
export function PartnerUpload(): React.JSX.Element {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [mois, setMois] = useState(lastMonth());
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function send(): void {
    if (files.length === 0) return;
    setMessage(null);
    startTransition(async () => {
      let saved = 0;
      let already = 0;
      const problems: string[] = [];
      const all: File[] = [];
      for (const file of files) {
        if (/\.zip$/i.test(file.name)) {
          try {
            all.push(...(await excelFilesOf(file)));
          } catch {
            problems.push(`« ${file.name} » n'a pas pu être ouvert`);
          }
        } else all.push(file);
      }
      for (const file of all) {
        const form = new FormData();
        form.set("mois", mois);
        form.set("succursale", succursaleOf(file.name));
        form.set("file", file, file.name);
        try {
          const result = await storePartnerFileAction(form);
          if (!result.success) problems.push(result.error);
          else if (result.data.saved) saved += 1;
          else already += 1;
        } catch {
          problems.push(`« ${file.name} » n'a pas pu être envoyé`);
        }
      }
      const parts = [saved ? `${saved} fichier(s) conservé(s)` : "", already ? `${already} déjà conservé(s)` : "", problems.length ? `à noter : ${problems.join(" ; ")}` : ""].filter(Boolean);
      setMessage({ tone: problems.length ? "error" : "success", text: `${parts.join(", ")}.` });
      setFiles([]);
      if (input.current) input.current.value = "";
      router.refresh();
    });
  }

  return (
    <div className="mb-3 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
      <label className="flex flex-col gap-1 text-sm">
        Mois des fichiers
        <input type="month" value={mois} onChange={(event) => setMois(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" />
      </label>
      <label className="flex min-w-60 flex-1 flex-col gap-1 text-sm">
        Fichiers Excel des succursales (ou un zip)
        <input ref={input} type="file" multiple accept=".xlsx,.xlsm,.xls,.zip" onChange={(event) => setFiles(Array.from(event.target.files ?? []))} className="text-sm" />
      </label>
      <Button type="button" disabled={pending || files.length === 0 || !mois} onClick={send}>
        <Upload />
        {pending ? "Envoi…" : `Conserver${files.length ? ` (${files.length})` : ""}`}
      </Button>
      {message ? (
        <Notice tone={message.tone} className="w-full">
          {message.text}
        </Notice>
      ) : null}
    </div>
  );
}
