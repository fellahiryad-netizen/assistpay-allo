-- Fichiers Excel établis pour les partenaires BDG (états par agence CAAT), conservés par mois.
CREATE TABLE IF NOT EXISTS `PartnerFile` (
    `id` VARCHAR(191) NOT NULL,
    `partenaire` VARCHAR(191) NOT NULL,
    `libelle` TEXT NOT NULL,
    `mois` VARCHAR(191) NOT NULL,
    `name` TEXT NOT NULL,
    `size` INTEGER NOT NULL,
    `data` LONGBLOB NOT NULL,
    `uploadedBy` VARCHAR(191) NOT NULL DEFAULT '',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `PartnerFile_partenaire_mois_idx`(`partenaire`, `mois`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
