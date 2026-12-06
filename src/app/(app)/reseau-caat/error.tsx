"use client";

import { RouteError } from "@/components/common/route-error";

/** Erreur de la page. */
export default function CaatReseauError({ error, reset }: Readonly<{ error: Error & { digest?: string }; reset: () => void }>): React.JSX.Element {
  return <RouteError error={error} reset={reset} title="Le réseau CAAT n'a pas pu s'afficher" />;
}
