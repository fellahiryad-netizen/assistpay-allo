-- Fichiers Excel établis pour les partenaires BDG (états par agence CAAT), conservés par mois.
CREATE TABLE IF NOT EXISTS "PartnerFile" (
    "id" TEXT NOT NULL,
    "partenaire" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "mois" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PartnerFile_partenaire_mois_idx" ON "PartnerFile"("partenaire", "mois");
