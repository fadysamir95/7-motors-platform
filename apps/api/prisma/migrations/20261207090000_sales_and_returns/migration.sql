-- Shipping an order is the sale: add RETURNED, and when/who shipped and returned. The separate shipping status column of the
-- previous migration is not needed (the order status says whether it shipped), so it is dropped again.
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'RETURNED';
ALTER TABLE "Order" DROP COLUMN "shippingStatus";
DROP TYPE "ShippingStatus";
ALTER TABLE "Order" ADD COLUMN "shippedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "shippedBy" TEXT;
ALTER TABLE "Order" ADD COLUMN "returnedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "returnedBy" TEXT;
-- Orders that shipped before this change: the time of their SHIPPED history entry.
UPDATE "Order" o SET "shippedAt" = h."createdAt", "shippedBy" = h."changedBy"
FROM (SELECT DISTINCT ON ("orderId") "orderId", "createdAt", "changedBy" FROM "OrderStatusHistory" WHERE "status" = 'SHIPPED' ORDER BY "orderId", "createdAt" ASC) h
WHERE o."id" = h."orderId" AND o."status" IN ('SHIPPED', 'DELIVERED');
