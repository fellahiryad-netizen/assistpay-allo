-- Listes de chaînes : TEXT[] PostgreSQL → JSONB, pour le même modèle que MySQL / MariaDB.
-- Les valeurs existantes sont conservées (tableau vide si la colonne était nulle).
-- Le déclencheur lit invoiceRefs : il doit être retiré avant de changer le type de la colonne.
DROP TRIGGER IF EXISTS "BankStatementLine_sync_allocations" ON "BankStatementLine";
DROP FUNCTION IF EXISTS sync_allocations();

ALTER TABLE "Invoice" ALTER COLUMN "paymentRefs" DROP DEFAULT;
ALTER TABLE "Invoice" ALTER COLUMN "paymentRefs" TYPE JSONB USING COALESCE(to_jsonb("paymentRefs"), '[]'::jsonb);
ALTER TABLE "Invoice" ALTER COLUMN "paymentRefs" SET DEFAULT '[]'::jsonb;
ALTER TABLE "Invoice" ALTER COLUMN "paymentRefs" SET NOT NULL;

ALTER TABLE "BankStatementLine" ALTER COLUMN "invoiceRefs" DROP DEFAULT;
ALTER TABLE "BankStatementLine" ALTER COLUMN "invoiceRefs" TYPE JSONB USING COALESCE(to_jsonb("invoiceRefs"), '[]'::jsonb);
ALTER TABLE "BankStatementLine" ALTER COLUMN "invoiceRefs" SET DEFAULT '[]'::jsonb;
ALTER TABLE "BankStatementLine" ALTER COLUMN "invoiceRefs" SET NOT NULL;

ALTER TABLE "PaymentRequest" ALTER COLUMN "pieces" DROP DEFAULT;
ALTER TABLE "PaymentRequest" ALTER COLUMN "pieces" TYPE JSONB USING COALESCE(to_jsonb("pieces"), '[]'::jsonb);
ALTER TABLE "PaymentRequest" ALTER COLUMN "pieces" SET DEFAULT '[]'::jsonb;
ALTER TABLE "PaymentRequest" ALTER COLUMN "pieces" SET NOT NULL;

ALTER TABLE "PaymentRequest" ALTER COLUMN "invoiceIds" DROP DEFAULT;
ALTER TABLE "PaymentRequest" ALTER COLUMN "invoiceIds" TYPE JSONB USING COALESCE(to_jsonb("invoiceIds"), '[]'::jsonb);
ALTER TABLE "PaymentRequest" ALTER COLUMN "invoiceIds" SET DEFAULT '[]'::jsonb;
ALTER TABLE "PaymentRequest" ALTER COLUMN "invoiceIds" SET NOT NULL;

ALTER TABLE "ProviderRib" ALTER COLUMN "noms" DROP DEFAULT;
ALTER TABLE "ProviderRib" ALTER COLUMN "noms" TYPE JSONB USING COALESCE(to_jsonb("noms"), '[]'::jsonb);
ALTER TABLE "ProviderRib" ALTER COLUMN "noms" SET DEFAULT '[]'::jsonb;
ALTER TABLE "ProviderRib" ALTER COLUMN "noms" SET NOT NULL;

ALTER TABLE "ProviderRib" ALTER COLUMN "types" DROP DEFAULT;
ALTER TABLE "ProviderRib" ALTER COLUMN "types" TYPE JSONB USING COALESCE(to_jsonb("types"), '[]'::jsonb);
ALTER TABLE "ProviderRib" ALTER COLUMN "types" SET DEFAULT '[]'::jsonb;
ALTER TABLE "ProviderRib" ALTER COLUMN "types" SET NOT NULL;

-- Le déclencheur des affectations lisait un TEXT[] ; il lit désormais le tableau JSON.
DROP TRIGGER IF EXISTS "BankStatementLine_sync_allocations" ON "BankStatementLine";
DROP FUNCTION IF EXISTS sync_allocations();

CREATE OR REPLACE FUNCTION sync_allocations() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  DELETE FROM "Allocation" WHERE "lineId" = NEW."id";
  INSERT INTO "Allocation" ("id", "lineId", "invoiceLegacyId", "part", "montant")
  SELECT gen_random_uuid()::text, NEW."id", t.legacy, t.part,
         CASE t.part WHEN 'debours' THEN i."debours" WHEN 'frais' THEN i."frais" ELSE i."montant" END
  FROM (
    SELECT DISTINCT split_part(r, ':', 1) AS legacy, COALESCE(NULLIF(split_part(r, ':', 2), ''), 'tout') AS part
    FROM jsonb_array_elements_text(COALESCE(NEW."invoiceRefs", '[]'::jsonb)) AS r
    WHERE split_part(r, ':', 1) <> '' AND split_part(r, ':', 1) NOT LIKE 'rh%'
  ) t
  LEFT JOIN "Invoice" i ON i."legacyId" = t.legacy;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "BankStatementLine_sync_allocations"
AFTER INSERT OR UPDATE OF "invoiceRefs" ON "BankStatementLine"
FOR EACH ROW EXECUTE FUNCTION sync_allocations();
