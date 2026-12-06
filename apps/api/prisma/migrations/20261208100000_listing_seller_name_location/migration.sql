-- Seller name (staff only) and where the car can be seen (public).
ALTER TABLE "CarListing" ADD COLUMN "sellerName" TEXT,
ADD COLUMN "inspectionGovernorate" TEXT,
ADD COLUMN "inspectionAddress" TEXT;
