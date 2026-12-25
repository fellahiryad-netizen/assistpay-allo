-- Fichiers de production conservés pour les régularisations 10 % (CAAT et CAAR).
CREATE TABLE IF NOT EXISTS `RegulFile` (
    `id` VARCHAR(191) NOT NULL,
    `produit` VARCHAR(191) NOT NULL,
    `succursale` VARCHAR(191) NOT NULL,
    `periode` TEXT NOT NULL,
    `name` TEXT NOT NULL,
    `size` INTEGER NOT NULL,
    `data` LONGBLOB NOT NULL,
    `uploadedBy` VARCHAR(191) NOT NULL DEFAULT '',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `RegulFile_produit_createdAt_idx`(`produit`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
