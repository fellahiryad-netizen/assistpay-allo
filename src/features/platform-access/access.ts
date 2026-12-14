import type { AuthUser } from "@/features/access/types";

/** Personnes autorisées à voir les accès à la plateforme : l'administrateur du suivi et le gérant. */
export const PLATFORM_ACCESS_EMAILS: readonly string[] = ["rfellahi@alloassistance.dz", "ahamadas@alloassistance.dz"];

/** Vrai si l'utilisateur peut voir et modifier les accès à la plateforme (liste fermée, quel que soit le profil). */
export function canSeePlatformAccess(user: Pick<AuthUser, "email" | "isAdmin">): boolean {
  return user.isAdmin && PLATFORM_ACCESS_EMAILS.includes(user.email.trim().toLowerCase());
}
