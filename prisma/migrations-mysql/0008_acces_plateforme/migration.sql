-- Comptes CALL360 des agences et succursales (CAAR, CAAT).
CREATE TABLE IF NOT EXISTS `PlatformAccount` (
    `id` VARCHAR(191) NOT NULL,
    `plateforme` VARCHAR(191) NOT NULL,
    `succursale` VARCHAR(191) NOT NULL DEFAULT '',
    `categorie` VARCHAR(191) NOT NULL DEFAULT 'AGENCE',
    `code` VARCHAR(191) NOT NULL DEFAULT '',
    `nom` VARCHAR(191) NOT NULL DEFAULT '',
    `identifiant` VARCHAR(191) NOT NULL DEFAULT '',
    `motDePasse` TEXT NOT NULL,
    `note` TEXT NOT NULL,
    `archive` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `PlatformAccount_plateforme_succursale_idx`(`plateforme`, `succursale`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
