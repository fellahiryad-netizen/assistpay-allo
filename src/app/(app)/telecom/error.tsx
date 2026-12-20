"use client";

import { RouteError } from "@/components/common/route-error";

/** Erreur de la page Suivi télécom. */
export default function TelecomError({ error, reset }: Readonly<{ error: Error & { digest?: string }; reset: () => void }>): React.JSX.Element {
  return <RouteError error={error} reset={reset} title="Suivi télécom indisponible" />;
}
