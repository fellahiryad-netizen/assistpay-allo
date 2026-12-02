-- Fichiers de production conservés pour les régularisations 10 % (CAAT et CAAR).
CREATE TABLE IF NOT EXISTS "RegulFile" (
    "id" TEXT NOT NULL,
    "produit" TEXT NOT NULL,
    "succursale" TEXT NOT NULL,
    "periode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RegulFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RegulFile_produit_createdAt_idx" ON "RegulFile"("produit", "createdAt");
