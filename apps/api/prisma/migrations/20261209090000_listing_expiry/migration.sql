-- A listing is public for a limited time. Listings published before this change get 30 days from now.
ALTER TABLE "CarListing" ADD COLUMN "expiresAt" TIMESTAMP(3);

CREATE INDEX "CarListing_status_expiresAt_idx" ON "CarListing"("status", "expiresAt");

UPDATE "CarListing" SET "expiresAt" = NOW() + INTERVAL '30 days' WHERE "status" = 'PUBLISHED' AND "expiresAt" IS NULL;
