-- Tenant ID photos (Aadhar card and passport photo)
ALTER TABLE "TenantProfile"
  ADD COLUMN "aadharPhotoPath" TEXT,
  ADD COLUMN "passportPhotoPath" TEXT;
