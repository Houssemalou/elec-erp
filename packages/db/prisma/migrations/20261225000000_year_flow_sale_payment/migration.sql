-- Active year (global data scoping) + sale payment tracking + monthly closure support

ALTER TABLE "store_settings"
  ADD COLUMN IF NOT EXISTS "activeYear" INTEGER NOT NULL DEFAULT 2026;

DO $$ BEGIN
  CREATE TYPE "SalePaymentStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "delivery_notes"
  ADD COLUMN IF NOT EXISTS "paidAmount" DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "paymentStatus" "SalePaymentStatus" NOT NULL DEFAULT 'PAID';

-- Backfill: existing validated POS sales are considered fully paid (legacy behavior)
UPDATE "delivery_notes"
SET "paidAmount" = "totalTTC",
    "paymentStatus" = 'PAID'
WHERE "source" = 'POS' AND "status" = 'VALIDATED' AND "paidAmount" = 0;

-- Cancelled sales: keep amount but mark unpaid for clarity
UPDATE "delivery_notes"
SET "paidAmount" = 0,
    "paymentStatus" = 'UNPAID'
WHERE "status" = 'CANCELLED';
