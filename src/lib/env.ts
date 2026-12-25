import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

/**
 * Variables d'environnement validées au démarrage.
 * Toute lecture de configuration passe par ce module (jamais `process.env` directement).
 */
export const env = createEnv({
  server: {
    DATABASE_URL: z
      .string()
      .url()
      .refine((value) => /^(postgres(ql)?|mysql|mariadb):/i.test(value), "DATABASE_URL doit commencer par postgresql://, postgres://, mysql:// ou mariadb://."),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET doit contenir au moins 32 caractères."),
    /** Secret des tâches planifiées (Vercel Cron) ; sans lui, la route planifiée reste fermée. */
    CRON_SECRET: z.string().min(16).optional(),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
    COOKIE_SECURE: z
      .enum(["true", "false"])
      // Sécurisé par défaut en production (HTTPS) ; « false » doit être demandé explicitement.
      .default(process.env.NODE_ENV === "production" ? "true" : "false")
      .transform((value) => value === "true"),
    /** Préfixe de sous-répertoire (ex. `/assistpay-allo`) ; vide à la racine du site. */
    ASSISTPAY_BASE_PATH: z.string().optional().default(""),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  },
  client: {
    NEXT_PUBLIC_ASSISTPAY_BASE_PATH: z.string().optional().default(""),
  },
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    SESSION_SECRET: process.env.SESSION_SECRET,
    CRON_SECRET: process.env.CRON_SECRET,
    SESSION_TTL_HOURS: process.env.SESSION_TTL_HOURS,
    COOKIE_SECURE: process.env.COOKIE_SECURE,
    ASSISTPAY_BASE_PATH: process.env.ASSISTPAY_BASE_PATH,
    NEXT_PUBLIC_ASSISTPAY_BASE_PATH: process.env.NEXT_PUBLIC_ASSISTPAY_BASE_PATH,
    NODE_ENV: process.env.NODE_ENV,
  },
  skipValidation: process.env.SKIP_ENV_VALIDATION === "1",
  emptyStringAsUndefined: true,
});
