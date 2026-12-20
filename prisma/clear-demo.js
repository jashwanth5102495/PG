// Removes all demo data. Keeps the super admin login and subscription plans.
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const counts = {};
  counts.refreshTokens = (await prisma.refreshToken.deleteMany()).count;
  counts.tenants = (await prisma.tenant.deleteMany()).count;
  counts.supportTickets = (await prisma.supportTicket.deleteMany()).count;
  counts.auditLogs = (await prisma.auditLog.deleteMany()).count;
  counts.idempotency = (await prisma.idempotencyRecord.deleteMany()).count;
  counts.fileAttachments = (await prisma.fileAttachment.deleteMany()).count;
  counts.expenseCategories = (await prisma.expenseCategory.deleteMany()).count;
  counts.expenses = (await prisma.expense.deleteMany()).count;
  counts.complaints = (await prisma.complaint.deleteMany()).count;
  counts.otherUsers = (await prisma.user.deleteMany({ where: { role: { not: 'SUPER_ADMIN' } } })).count;
  counts.platformSettings = (await prisma.platformSetting.deleteMany()).count;
  console.log('Cleared:', counts);
  const admin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
  console.log('Super admin left:', admin ? admin.email : 'none');
  const plans = await prisma.subscriptionPlan.count();
  console.log('Plans left:', plans);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
