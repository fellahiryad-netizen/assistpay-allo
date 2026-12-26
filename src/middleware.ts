import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session-token";
import { cookiePath, withBasePath } from "@/lib/base-path";

/** Première valeur d'un en-tête potentiellement répété (`a, b`). */
function firstHeaderValue(value: string | null): string | null {
  const first = value?.split(",")[0]?.trim();
  return first ? first : null;
}

/**
 * Première barrière : toute page hors connexion exige un jeton de session valide.
 * Les droits fins (onglets, niveaux) sont contrôlés dans les services, à chaque requête.
 * La redirection est absolue avec l'origine publique (en-têtes du reverse-proxy), afin de ne
 * jamais exposer l'adresse interne du processus Node.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token, env.SESSION_SECRET) : null;
  const isLogin = request.nextUrl.pathname === "/connexion";
  if (!session && !isLogin) {
    const forwardedHost = firstHeaderValue(request.headers.get("x-forwarded-host"));
    const localHost = forwardedHost === null || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(forwardedHost);
    const protocol = localHost ? request.nextUrl.protocol : "https:";
    const origin = forwardedHost ? `${protocol}//${forwardedHost}` : request.nextUrl.origin;
    const response = NextResponse.redirect(new URL(withBasePath("/connexion"), origin));
    if (token) response.cookies.delete({ name: SESSION_COOKIE, path: cookiePath() });
    return response;
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/health|api/cron|_next/static|_next/image|favicon.ico|icon.png|logo-allo.png|logo-allo-entree.png).*)"],
};
