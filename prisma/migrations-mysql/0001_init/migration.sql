-- AssistPay — schéma initial MySQL / MariaDB (même modèle que PostgreSQL).
-- Listes de chaînes en JSON ; fichiers binaires en LONGBLOB.

CREATE TABLE `User` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `firstName` VARCHAR(191) NOT NULL DEFAULT '',
    `lastName` VARCHAR(191) NOT NULL DEFAULT '',
    `profile` ENUM('ADMINISTRATEUR', 'DIRECTION', 'EQUIPE_FACTURATION', 'CHARGE_FACTURATION', 'COMPTABLE', 'RH', 'PARTENAIRE') NOT NULL DEFAULT 'CHARGE_FACTURATION',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `passwordHash` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `lastLoginAt` DATETIME(3) NULL,

    UNIQUE INDEX `User_email_key`(`email`),
    INDEX `User_profile_idx`(`profile`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `UserModuleAccess` (
    `userId` VARCHAR(191) NOT NULL,
    `module` ENUM('DASH', 'PILOT', 'QC', 'FCLI', 'FFOUR', 'PART', 'FACT', 'CAAR', 'BDG', 'DP', 'VIR', 'RELEVE', 'RH') NOT NULL,
    `level` ENUM('NONE', 'VIEW', 'EDIT') NOT NULL,

    PRIMARY KEY (`userId`, `module`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Invoice` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `sens` ENUM('CREDIT', 'DEBIT') NOT NULL,
    `status` ENUM('EN_ATTENTE', 'REGLE', 'ANNULE') NOT NULL DEFAULT 'EN_ATTENTE',
    `categorie` VARCHAR(191) NOT NULL DEFAULT '',
    `tiers` VARCHAR(191) NOT NULL DEFAULT '',
    `numero` VARCHAR(191) NOT NULL DEFAULT '',
    `libelle` TEXT NOT NULL DEFAULT (''),
    `montant` DECIMAL(14, 2) NOT NULL,
    `montantGlobal` DECIMAL(14, 2) NULL,
    `dateOperation` DATE NULL,
    `dateFacture` DATE NULL,
    `annee` INTEGER NULL,
    `mode` ENUM('VIREMENT', 'CHEQUE', 'VERSEMENT', 'AUTRE') NULL,
    `cheque` VARCHAR(191) NOT NULL DEFAULT '',
    `banque` VARCHAR(191) NOT NULL DEFAULT '',
    `nature` VARCHAR(191) NOT NULL DEFAULT '',
    `classe` INTEGER NULL,
    `succursale` VARCHAR(191) NOT NULL DEFAULT '',
    `periode` VARCHAR(191) NOT NULL DEFAULT '',
    `debours` DECIMAL(14, 2) NULL,
    `frais` DECIMAL(14, 2) NULL,
    `paymentRefs` JSON NOT NULL DEFAULT ('[]'),
    `origine` VARCHAR(191) NOT NULL DEFAULT '',
    `ordre` DOUBLE NULL,
    `archived` BOOLEAN NOT NULL DEFAULT false,
    `payroll` BOOLEAN NOT NULL DEFAULT false,
    `extra` JSON NOT NULL DEFAULT ('{}'),
    `createdById` VARCHAR(191) NULL,
    `updatedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Invoice_legacyId_key`(`legacyId`),
    INDEX `Invoice_sens_status_idx`(`sens`, `status`),
    INDEX `Invoice_categorie_idx`(`categorie`),
    INDEX `Invoice_tiers_idx`(`tiers`),
    INDEX `Invoice_annee_idx`(`annee`),
    INDEX `Invoice_dateOperation_idx`(`dateOperation`),
    INDEX `Invoice_payroll_idx`(`payroll`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BankStatementLine` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `libelle` TEXT NOT NULL DEFAULT (''),
    `montant` DECIMAL(14, 2) NOT NULL,
    `sens` ENUM('CREDIT', 'DEBIT') NOT NULL,
    `numero` VARCHAR(191) NOT NULL DEFAULT '',
    `type` VARCHAR(191) NOT NULL DEFAULT '',
    `status` ENUM('A_TRAITER', 'RAPPROCHE', 'DEJA', 'IGNORE', 'AJOUTE') NOT NULL DEFAULT 'A_TRAITER',
    `invoiceRefs` JSON NOT NULL DEFAULT ('[]'),
    `importedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `extra` JSON NOT NULL DEFAULT ('{}'),

    UNIQUE INDEX `BankStatementLine_legacyId_key`(`legacyId`),
    INDEX `BankStatementLine_date_idx`(`date`),
    INDEX `BankStatementLine_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PaymentRequest` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `num` INTEGER NOT NULL,
    `ref` VARCHAR(191) NOT NULL DEFAULT '',
    `beneficiaire` VARCHAR(191) NOT NULL DEFAULT '',
    `adresse` TEXT NOT NULL DEFAULT (''),
    `date` DATE NULL,
    `mode` VARCHAR(191) NOT NULL DEFAULT '',
    `montant` DECIMAL(14, 2) NOT NULL,
    `nature` VARCHAR(191) NOT NULL DEFAULT '',
    `produit` VARCHAR(191) NOT NULL DEFAULT '',
    `status` VARCHAR(191) NOT NULL DEFAULT '',
    `source` VARCHAR(191) NOT NULL DEFAULT '',
    `pieces` JSON NOT NULL DEFAULT ('[]'),
    `invoiceIds` JSON NOT NULL DEFAULT ('[]'),
    `archived` BOOLEAN NOT NULL DEFAULT false,
    `extra` JSON NOT NULL DEFAULT ('{}'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PaymentRequest_legacyId_key`(`legacyId`),
    INDEX `PaymentRequest_num_idx`(`num`),
    INDEX `PaymentRequest_beneficiaire_idx`(`beneficiaire`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `IssuedInvoice` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `num` VARCHAR(191) NOT NULL DEFAULT '',
    `client` VARCHAR(191) NOT NULL DEFAULT '',
    `date` DATE NULL,
    `ht` DECIMAL(14, 2) NOT NULL,
    `tva` DECIMAL(14, 2) NOT NULL,
    `ttc` DECIMAL(14, 2) NOT NULL,
    `objet` TEXT NOT NULL DEFAULT (''),
    `invoiceLegacyId` VARCHAR(191) NULL,
    `payload` JSON NOT NULL DEFAULT ('{}'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `IssuedInvoice_legacyId_key`(`legacyId`),
    INDEX `IssuedInvoice_client_idx`(`client`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CaarProduction` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `annee` INTEGER NOT NULL,
    `mois` INTEGER NOT NULL,
    `succursale` VARCHAR(191) NOT NULL DEFAULT '',
    `fichier` TEXT NOT NULL DEFAULT (''),
    `status` VARCHAR(191) NOT NULL DEFAULT '',
    `payload` JSON NOT NULL DEFAULT ('{}'),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `CaarProduction_legacyId_key`(`legacyId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CaarProductionChunk` (
    `id` VARCHAR(191) NOT NULL,
    `productionId` VARCHAR(191) NOT NULL,
    `k` INTEGER NOT NULL,
    `rows` JSON NOT NULL,

    UNIQUE INDEX `CaarProductionChunk_productionId_k_key`(`productionId`, `k`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ProviderRib` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL DEFAULT '',
    `key` VARCHAR(191) NOT NULL DEFAULT '',
    `rib` VARCHAR(191) NOT NULL,
    `noms` JSON NOT NULL DEFAULT ('[]'),
    `types` JSON NOT NULL DEFAULT ('[]'),
    `wilaya` VARCHAR(191) NOT NULL DEFAULT '',
    `status` VARCHAR(191) NOT NULL DEFAULT 'actif',
    `origine` VARCHAR(191) NOT NULL DEFAULT '',
    `extra` JSON NOT NULL DEFAULT ('{}'),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ProviderRib_legacyId_key`(`legacyId`),
    INDEX `ProviderRib_rib_idx`(`rib`),
    INDEX `ProviderRib_key_idx`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `TransferBatch` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `ref` VARCHAR(191) NOT NULL DEFAULT '',
    `type` VARCHAR(191) NOT NULL DEFAULT '',
    `annee` INTEGER NULL,
    `mois` VARCHAR(191) NOT NULL DEFAULT '',
    `fichier` TEXT NOT NULL DEFAULT (''),
    `debit` DECIMAL(14, 2) NOT NULL,
    `credit` DECIMAL(14, 2) NOT NULL,
    `nb` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(191) NOT NULL DEFAULT '',
    `verdict` TEXT NOT NULL DEFAULT (''),
    `lines` JSON NOT NULL DEFAULT ('[]'),
    `extra` JSON NOT NULL DEFAULT ('{}'),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `TransferBatch_legacyId_key`(`legacyId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `HrEntry` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `date` DATE NULL,
    `annee` INTEGER NULL,
    `mois` VARCHAR(191) NOT NULL DEFAULT '',
    `beneficiaire` VARCHAR(191) NOT NULL DEFAULT '',
    `libelle` TEXT NOT NULL DEFAULT (''),
    `montant` DECIMAL(14, 2) NOT NULL,
    `sens` ENUM('PAIEMENT', 'RETOUR') NOT NULL,
    `nature` VARCHAR(191) NOT NULL DEFAULT '',
    `mode` VARCHAR(191) NOT NULL DEFAULT '',
    `banque` VARCHAR(191) NOT NULL DEFAULT '',
    `cheque` VARCHAR(191) NOT NULL DEFAULT '',
    `classe` INTEGER NULL,
    `ordre` DOUBLE NULL,
    `origine` VARCHAR(191) NOT NULL DEFAULT '',
    `categorieOrigine` VARCHAR(191) NOT NULL DEFAULT '',
    `extra` JSON NOT NULL DEFAULT ('{}'),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `HrEntry_legacyId_key`(`legacyId`),
    INDEX `HrEntry_annee_idx`(`annee`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Reminder` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NOT NULL,
    `partenaire` VARCHAR(191) NOT NULL DEFAULT '',
    `montant` DECIMAL(14, 2) NOT NULL,
    `nb` INTEGER NOT NULL DEFAULT 0,
    `sentAt` DATETIME(3) NOT NULL,
    `payload` JSON NOT NULL DEFAULT ('{}'),

    UNIQUE INDEX `Reminder_legacyId_key`(`legacyId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `JournalEntry` (
    `id` VARCHAR(191) NOT NULL,
    `legacyId` VARCHAR(191) NULL,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `userId` VARCHAR(191) NULL,
    `userName` VARCHAR(191) NOT NULL DEFAULT '',
    `action` TEXT NOT NULL,
    `objet` TEXT NOT NULL DEFAULT (''),
    `admin` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `JournalEntry_legacyId_key`(`legacyId`),
    INDEX `JournalEntry_at_idx`(`at`),
    INDEX `JournalEntry_admin_at_idx`(`admin`, `at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Setting` (
    `key` VARCHAR(191) NOT NULL,
    `value` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `UserModuleAccess` ADD CONSTRAINT `UserModuleAccess_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `CaarProductionChunk` ADD CONSTRAINT `CaarProductionChunk_productionId_fkey` FOREIGN KEY (`productionId`) REFERENCES `CaarProduction`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `JournalEntry` ADD CONSTRAINT `JournalEntry_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
