import type { NextConfig } from "next";
import { normalizeBasePath } from "./src/lib/base-path";

const basePath = normalizeBasePath(process.env.ASSISTPAY_BASE_PATH);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(basePath ? { basePath, assetPrefix: basePath } : {}),
  env: {
    NEXT_PUBLIC_ASSISTPAY_BASE_PATH: basePath,
  },
  // En-têtes de sécurité : pas d'affichage dans un cadre d'un autre site, pas de détection de type, référent limité.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
  serverExternalPackages: ["pg", "@prisma/adapter-pg", "mariadb", "@prisma/adapter-mariadb", "unpdf"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
