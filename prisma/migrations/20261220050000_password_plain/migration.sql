-- Saved plain password so the super admin can read it for the PG owner.
ALTER TABLE "User" ADD COLUMN "passwordPlain" TEXT;
