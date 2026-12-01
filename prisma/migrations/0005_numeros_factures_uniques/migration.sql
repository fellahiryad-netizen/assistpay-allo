-- Deux factures émises ne peuvent pas porter le même numéro (les numéros vides restent permis).
CREATE UNIQUE INDEX IF NOT EXISTS "IssuedInvoice_num_unique" ON "IssuedInvoice" ("num") WHERE "num" <> '';
