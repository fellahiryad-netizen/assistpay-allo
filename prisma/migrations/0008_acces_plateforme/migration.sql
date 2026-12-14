-- Comptes CALL360 des agences et succursales (CAAR, CAAT).
CREATE TABLE IF NOT EXISTS "PlatformAccount" (
    "id" TEXT NOT NULL,
    "plateforme" TEXT NOT NULL,
    "succursale" TEXT NOT NULL DEFAULT '',
    "categorie" TEXT NOT NULL DEFAULT 'AGENCE',
    "code" TEXT NOT NULL DEFAULT '',
    "nom" TEXT NOT NULL DEFAULT '',
    "identifiant" TEXT NOT NULL DEFAULT '',
    "motDePasse" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "archive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformAccount_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PlatformAccount_plateforme_succursale_idx" ON "PlatformAccount"("plateforme", "succursale");
ALTER TABLE "PlatformAccount" ENABLE ROW LEVEL SECURITY;
