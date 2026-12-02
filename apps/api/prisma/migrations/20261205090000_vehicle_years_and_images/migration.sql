-- Production years of a vehicle version (yearTo empty = still produced) and its photo gallery.
-- Positions 0-4 are the five required views (front, rear, side, interior, dashboard); position 0 is the primary photo
-- and is mirrored in "VehicleModel"."imageUrl". Positions 5 and above are reserved for optional supplementary photos.
ALTER TABLE "VehicleModel" ADD COLUMN "yearFrom" INTEGER;
ALTER TABLE "VehicleModel" ADD COLUMN "yearTo" INTEGER;
ALTER TABLE "VehicleModel" ADD CONSTRAINT "VehicleModel_years_check" CHECK ("yearFrom" IS NULL OR "yearTo" IS NULL OR "yearFrom" <= "yearTo");

CREATE TABLE "VehicleModelImage" (
    "id" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VehicleModelImage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VehicleModelImage_modelId_position_key" ON "VehicleModelImage"("modelId", "position");
ALTER TABLE "VehicleModelImage" ADD CONSTRAINT "VehicleModelImage_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "VehicleModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
