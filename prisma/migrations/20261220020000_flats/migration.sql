-- Floor > Flat > Room > Bed hierarchy
CREATE TABLE "Flat" (
  "id" TEXT NOT NULL,
  "floorId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "number" TEXT,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Flat_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Flat" ADD CONSTRAINT "Flat_floorId_fkey"
  FOREIGN KEY ("floorId") REFERENCES "Floor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Room" ADD COLUMN "flatId" TEXT;
ALTER TABLE "Room" ADD CONSTRAINT "Room_flatId_fkey"
  FOREIGN KEY ("flatId") REFERENCES "Flat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing rooms become flats so no owner data is lost.
DO $$
DECLARE r RECORD;
DECLARE fid TEXT;
BEGIN
  FOR r IN SELECT * FROM "Room" WHERE "flatId" IS NULL LOOP
    fid := gen_random_uuid()::text;
    INSERT INTO "Flat" ("id", "floorId", "name", "number", "status", "createdAt", "updatedAt")
    VALUES (fid, r."floorId", r."roomNumber", r."roomNumber", 'active', now(), now());
    UPDATE "Room" SET "flatId" = fid WHERE "id" = r."id";
  END LOOP;
END $$;
