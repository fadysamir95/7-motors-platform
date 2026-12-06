-- Car color (a fixed list, optional for old listings) and the seller's phone (staff only).
ALTER TABLE "CarListing" ADD COLUMN "color" TEXT,
ADD COLUMN "sellerPhone" TEXT;
