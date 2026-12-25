-- Deux factures émises ne peuvent pas porter le même numéro (les numéros vides restent permis).
ALTER TABLE `IssuedInvoice` ADD COLUMN `numUnique` VARCHAR(191) GENERATED ALWAYS AS (NULLIF(`num`, '')) STORED;
CREATE UNIQUE INDEX `IssuedInvoice_num_unique` ON `IssuedInvoice`(`numUnique`);
