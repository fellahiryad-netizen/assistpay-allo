"use client";

import { RouteError } from "@/components/common/route-error";

/** Erreur de la page des doublons. */
export default function DuplicatesError({ error, reset }: Readonly<{ error: Error & { digest?: string }; reset: () => void }>): React.JSX.Element {
  return <RouteError error={error} reset={reset} title="Les doublons n’ont pas pu s’afficher" />;
}
