-- AlterTable
ALTER TABLE "CarListing" ADD COLUMN     "inspectionReportName" TEXT,
ADD COLUMN     "inspectionReportUrl" TEXT;

-- AlterTable
ALTER TABLE "VehicleModel" ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "WholesaleRequest" ADD COLUMN     "address" TEXT;

-- CreateIndex
CREATE INDEX "VehicleModel_parentId_idx" ON "VehicleModel"("parentId");

-- AddForeignKey
ALTER TABLE "VehicleModel" ADD CONSTRAINT "VehicleModel_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "VehicleModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

