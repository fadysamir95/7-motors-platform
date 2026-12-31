-- Only additions: one new table for store searches that found nothing. No existing table is touched.
CREATE TABLE "SearchMiss" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "display" TEXT NOT NULL,
    "modelId" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 1,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchMiss_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SearchMiss_day_term_modelId_key" ON "SearchMiss"("day", "term", "modelId");
