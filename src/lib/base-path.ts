/**
 * Préfixe de publication de l'application (ex. `/assistpay-allo`).
 * Vide lorsque AssistPay est servi à la racine du site.
 */

/**
 * Normalise un préfixe : chaîne vide, ou chemin commençant par `/` sans slash final.
 * @param raw Valeur brute lue dans l'environnement.
 */
export function normalizeBasePath(raw: string | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "/") return "";
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withSlash.endsWith("/") ? withSlash.slice(0, -1) : withSlash;
}

/**
 * Préfixe actif, lu depuis la variable publique injectée au build.
 * Les composants client ne peuvent pas importer `@/lib/env` (secret de base).
 * `next.config.ts` recopie `ASSISTPAY_BASE_PATH` vers `NEXT_PUBLIC_ASSISTPAY_BASE_PATH`.
 */
export function getBasePath(): string {
  return normalizeBasePath(process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH);
}

/**
 * Préfixe un chemin interne (`/factures`, `/api/...`, `/logo-allo.png`).
 * Laisse inchangés les URL absolues, `mailto:`, `tel:` et les chemins déjà préfixés.
 * @param path Chemin ou URL.
 */
export function withBasePath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const base = getBasePath();
  if (!base) return path;
  if (path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`)) return path;
  return `${base}${path}`;
}

/** Chemin du cookie de session : `/` en local, le préfixe en sous-répertoire. */
export function cookiePath(): string {
  return getBasePath() || "/";
}
