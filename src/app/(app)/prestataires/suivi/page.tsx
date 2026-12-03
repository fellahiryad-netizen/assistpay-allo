import { redirect } from "next/navigation";

/** Ancienne adresse du tableau de bord des paiements, retiré : on renvoie vers le suivi des paiements prestataires. */
export default function ProviderTrackingRedirect(): never {
  redirect("/prestataires");
}
