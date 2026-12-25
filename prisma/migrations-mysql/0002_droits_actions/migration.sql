-- Droits par onglet et par action (boutons) : alertes, historique, prestataires, vérification BDG GAM, barème CAAR,
-- exports, imports, rectification et demande de suppression.
ALTER TABLE `UserModuleAccess` MODIFY `module` ENUM('DASH', 'PILOT', 'QC', 'FCLI', 'FFOUR', 'PART', 'FACT', 'CAAR', 'BDG', 'DP', 'VIR', 'RELEVE', 'RH', 'ALERT', 'HIST', 'PREST', 'BDGV', 'CAARB', 'A_EXPORT', 'A_IMPORT', 'A_RECT', 'A_SUPPR') NOT NULL;
