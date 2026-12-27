-- Only additions: empty columns and one new column default. Nothing is dropped, renamed or rewritten; existing rows keep their values.
-- Car listings: the traffic unit (replaces the governorate for new listings) and the trim level.
ALTER TABLE "CarListing" ADD COLUMN IF NOT EXISTS "trafficUnit" TEXT;
ALTER TABLE "CarListing" ADD COLUMN IF NOT EXISTS "trimLevel" TEXT;

-- Low-stock warnings: new parts start at 2 (existing parts keep the threshold they have) and a part can opt out until it is out of stock.
ALTER TABLE "Inventory" ALTER COLUMN "lowStockThreshold" SET DEFAULT 2;
ALTER TABLE "Inventory" ADD COLUMN IF NOT EXISTS "lowStockIgnored" BOOLEAN NOT NULL DEFAULT false;

-- Orders: who delivered it and when (after shipping, or straight from confirmed for a branch pickup).
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveredBy" TEXT;
