-- Owner login username + full owner profile details on Tenant
ALTER TABLE "User" ADD COLUMN "username" TEXT;
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

ALTER TABLE "Tenant"
  ADD COLUMN "ownerName" TEXT,
  ADD COLUMN "mobileNumber" TEXT,
  ADD COLUMN "alternateMobile" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "pinCode" TEXT,
  ADD COLUMN "totalFloors" INTEGER,
  ADD COLUMN "totalFlats" INTEGER,
  ADD COLUMN "totalBeds" INTEGER;
