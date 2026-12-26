import { redirect } from "next/navigation";
import { withBasePath } from "@/lib/base-path";

/** Ancienne adresse du tableau de bord des paiements, retiré : on renvoie vers le suivi des paiements prestataires. */
export default function ProviderTrackingRedirect(): never {
  redirect(withBasePath("/prestataires"));
}
