"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteRejectedBatchesAction } from "@/app/actions/transfer-actions";
import { Button } from "@/components/ui/button";

/** Supprime un ou plusieurs envois rejetés, après confirmation. */
export function DeleteRejected({ ids, label, confirmText }: Readonly<{ ids: string[]; label: string; confirmText: string }>): React.JSX.Element {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function run(): void {
    if (!window.confirm(confirmText)) return;
    startTransition(async () => {
      const result = await deleteRejectedBatchesAction({ ids });
      setError(result.success ? "" : result.error);
    });
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button size="sm" variant="outline" disabled={pending} onClick={run} title="Supprimer définitivement">
        <Trash2 />
        {label}
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
