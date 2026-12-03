import { Skeleton } from "@/components/ui/skeleton";

/** Chargement de la page des doublons. */
export default function DuplicatesLoading(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-40" />
    </div>
  );
}
