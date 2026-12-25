-- Journal : état avant / après d'une modification (colonnes facultatives, rien n'est retiré).
ALTER TABLE `JournalEntry` ADD COLUMN `entity` VARCHAR(191) NULL;
ALTER TABLE `JournalEntry` ADD COLUMN `entityId` VARCHAR(191) NULL;
ALTER TABLE `JournalEntry` ADD COLUMN `avant` JSON NULL;
ALTER TABLE `JournalEntry` ADD COLUMN `apres` JSON NULL;
CREATE INDEX `JournalEntry_entity_entityId_idx` ON `JournalEntry`(`entity`, `entityId`);

-- Affectations : une ligne par (ligne du relevé, facture, partie), avec le montant affecté.
-- Tenue à jour automatiquement depuis BankStatementLine.invoiceRefs (déclencheur) : rien ne change dans les écrans.
CREATE TABLE `Allocation` (
    `id` VARCHAR(191) NOT NULL,
    `lineId` VARCHAR(191) NOT NULL,
    `invoiceLegacyId` VARCHAR(191) NOT NULL,
    `part` VARCHAR(191) NOT NULL DEFAULT 'tout',
    `montant` DECIMAL(14, 2) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Allocation_lineId_invoiceLegacyId_part_key`(`lineId`, `invoiceLegacyId`, `part`),
    INDEX `Allocation_invoiceLegacyId_idx`(`invoiceLegacyId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Allocation` ADD CONSTRAINT `Allocation_lineId_fkey` FOREIGN KEY (`lineId`) REFERENCES `BankStatementLine`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Compatible MySQL 8 et MariaDB 10.4+ : parcours du tableau JSON sans JSON_TABLE.
DROP PROCEDURE IF EXISTS `assistpay_sync_allocations`;
CREATE PROCEDURE `assistpay_sync_allocations`(IN p_line_id VARCHAR(191), IN p_refs JSON)
BEGIN
    DECLARE i INT DEFAULT 0;
    DECLARE n INT DEFAULT 0;
    DECLARE v_ref TEXT;
    DECLARE v_legacy VARCHAR(191);
    DECLARE v_part VARCHAR(191);
    DECLARE v_colon INT;

    DELETE FROM `Allocation` WHERE `lineId` = p_line_id;
    IF p_refs IS NOT NULL THEN
        SET n = JSON_LENGTH(p_refs);
    END IF;

    WHILE i < n DO
        SET v_ref = JSON_UNQUOTE(JSON_EXTRACT(p_refs, CONCAT('$[', i, ']')));
        IF v_ref IS NOT NULL AND v_ref <> '' AND v_ref NOT LIKE 'rh%' THEN
            SET v_colon = LOCATE(':', v_ref);
            IF v_colon = 0 THEN
                SET v_legacy = v_ref;
                SET v_part = 'tout';
            ELSE
                SET v_legacy = SUBSTRING(v_ref, 1, v_colon - 1);
                SET v_part = SUBSTRING(v_ref, v_colon + 1);
                IF v_part = '' THEN
                    SET v_part = 'tout';
                END IF;
            END IF;
            IF v_legacy <> '' AND v_legacy NOT LIKE 'rh%' THEN
                INSERT INTO `Allocation` (`id`, `lineId`, `invoiceLegacyId`, `part`, `montant`)
                SELECT UUID(), p_line_id, v_legacy, v_part,
                       CASE v_part WHEN 'debours' THEN i2.`debours` WHEN 'frais' THEN i2.`frais` ELSE i2.`montant` END
                FROM (SELECT 1) AS dummy
                LEFT JOIN `Invoice` i2 ON i2.`legacyId` = v_legacy
                ON DUPLICATE KEY UPDATE `montant` = VALUES(`montant`);
            END IF;
        END IF;
        SET i = i + 1;
    END WHILE;
END;

CREATE TRIGGER `BankStatementLine_sync_allocations_ai`
AFTER INSERT ON `BankStatementLine`
FOR EACH ROW
CALL assistpay_sync_allocations(NEW.`id`, NEW.`invoiceRefs`);

CREATE TRIGGER `BankStatementLine_sync_allocations_au`
AFTER UPDATE ON `BankStatementLine`
FOR EACH ROW
CALL assistpay_sync_allocations(NEW.`id`, NEW.`invoiceRefs`);

-- Reprise de l'existant (base vide à l'installation : aucun effet).
-- Les lignes déjà présentes sont resynchronisées une par une via la procédure, depuis un curseur.
DROP PROCEDURE IF EXISTS `assistpay_backfill_allocations`;
CREATE PROCEDURE `assistpay_backfill_allocations`()
BEGIN
    DECLARE done INT DEFAULT 0;
    DECLARE v_id VARCHAR(191);
    DECLARE v_refs JSON;
    DECLARE cur CURSOR FOR SELECT `id`, `invoiceRefs` FROM `BankStatementLine`;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;
    OPEN cur;
    read_loop: LOOP
        FETCH cur INTO v_id, v_refs;
        IF done = 1 THEN
            LEAVE read_loop;
        END IF;
        CALL assistpay_sync_allocations(v_id, v_refs);
    END LOOP;
    CLOSE cur;
END;
CALL assistpay_backfill_allocations();
DROP PROCEDURE IF EXISTS `assistpay_backfill_allocations`;
