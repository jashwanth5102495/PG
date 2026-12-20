-- Beds can now belong directly to a flat (no room needed).
ALTER TABLE "Bed" ADD COLUMN "flatId" TEXT;
ALTER TABLE "Bed" ALTER COLUMN "roomId" DROP NOT NULL;
ALTER TABLE "Bed" ADD CONSTRAINT "Bed_flatId_fkey" FOREIGN KEY ("flatId") REFERENCES "Flat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "Bed_flatId_idx" ON "Bed"("flatId");
