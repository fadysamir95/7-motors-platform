-- Indexes for the queries measured on 100,000 orders / 300,000 order items / 40,000 bookings. Index creation only: no data or column changes.
-- IF NOT EXISTS keeps this safe on a database where an index was already created by hand or by `db push`.
CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt");
CREATE INDEX IF NOT EXISTS "Order_status_createdAt_idx" ON "Order"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Order_status_shippedAt_idx" ON "Order"("status", "shippedAt");
CREATE INDEX IF NOT EXISTS "Order_customerId_createdAt_idx" ON "Order"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "OrderItem_orderId_idx" ON "OrderItem"("orderId");
CREATE INDEX IF NOT EXISTS "OrderItem_productId_idx" ON "OrderItem"("productId");
CREATE INDEX IF NOT EXISTS "OrderStatusHistory_orderId_idx" ON "OrderStatusHistory"("orderId");
CREATE INDEX IF NOT EXISTS "ServiceBooking_date_status_idx" ON "ServiceBooking"("date", "status");
CREATE INDEX IF NOT EXISTS "ServiceBooking_customerId_idx" ON "ServiceBooking"("customerId");

-- The schema declares `slotId @unique` (one active booking per slot) but no earlier migration created the index, so a
-- database built from migrations alone had no guarantee. Fails if two bookings already share a slot (none on the dev DB).
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceBooking_slotId_key" ON "ServiceBooking"("slotId");
