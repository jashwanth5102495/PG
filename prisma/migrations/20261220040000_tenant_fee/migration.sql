-- Fee set by the owner for each tenant
ALTER TABLE "TenantProfile" ADD COLUMN "feeAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;
