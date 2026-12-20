-- Add mobileNumber column to User (used for login by mobile number)
ALTER TABLE "User" ADD COLUMN "mobileNumber" TEXT;
CREATE UNIQUE INDEX "User_mobileNumber_key" ON "User"("mobileNumber");
