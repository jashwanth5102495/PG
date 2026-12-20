-- AlterTable
ALTER TABLE "Bed" ALTER COLUMN "bedStatus" SET DEFAULT 'available';

-- AlterTable
ALTER TABLE "BedAllocation" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Booking" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Complaint" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Floor" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Notification" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Property" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "RentInvoice" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Room" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "Subscription" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "SubscriptionPayment" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "SupportTicket" ALTER COLUMN "status" SET DEFAULT 'active';

-- AlterTable
ALTER TABLE "TenantProfile" ALTER COLUMN "status" SET DEFAULT 'active';
