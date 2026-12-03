-- New order vocabulary (CONFIRMED -> PROCESSING -> COMPLETED, or CANCELLED), a shipping status kept apart from it, an
-- explicit "this order holds stock" flag, and when/who completed or cancelled an order. The new enum values are used only
-- by the next migration (a value added to an enum cannot be used in the same transaction).
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';

CREATE TYPE "ShippingStatus" AS ENUM ('NOT_SHIPPED', 'SHIPPED', 'DELIVERED');

ALTER TABLE "Order" ADD COLUMN "shippingStatus" "ShippingStatus" NOT NULL DEFAULT 'NOT_SHIPPED';
ALTER TABLE "Order" ADD COLUMN "stockHeld" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "completedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "completedBy" TEXT;
ALTER TABLE "Order" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "cancelledBy" TEXT;

-- Existing rows: an unpaid order is the only kind that still holds a reservation (paid ones already consumed their stock).
UPDATE "Order" SET "stockHeld" = true WHERE "status" = 'PENDING_PAYMENT';
UPDATE "Order" SET "shippingStatus" = 'SHIPPED' WHERE "status" = 'SHIPPED';
UPDATE "Order" SET "shippingStatus" = 'DELIVERED' WHERE "status" = 'DELIVERED';
-- When cancelled orders were cancelled, from the history that already exists.
UPDATE "Order" o SET "cancelledAt" = h."createdAt", "cancelledBy" = h."changedBy"
FROM (SELECT DISTINCT ON ("orderId") "orderId", "createdAt", "changedBy" FROM "OrderStatusHistory" WHERE "status" = 'CANCELLED' ORDER BY "orderId", "createdAt" DESC) h
WHERE o."id" = h."orderId" AND o."status" = 'CANCELLED';
