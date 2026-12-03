"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CopyX } from "lucide-react";

/** Bandeau d'alerte : des factures fournisseurs ressemblent à des doublons. Reste affiché tant qu'il y en a, sauf sur la page des doublons elle-même. */
export function DuplicatesBanner({ groups, invoices, providers }: Readonly<{ groups: number; invoices: number; providers: string[] }>): React.JSX.Element | null {
  const pathname = usePathname();
  if (!groups || pathname.startsWith("/factures/doublons")) return null;
  const names = providers.slice(0, 3).join(", ");
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/60 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" role="status">
      <CopyX className="size-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">{groups} doublon(s) possible(s) parmi les factures fournisseurs</span> ({invoices} factures à vérifier{names ? ` : ${names}${providers.length > 3 ? "…" : ""}` : ""}).
      </p>
      <Link href="/factures/doublons" className="rounded-md border border-amber-600/60 px-3 py-1.5 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40">
        Voir les doublons
      </Link>
    </div>
  );
}
