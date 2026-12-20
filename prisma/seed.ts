import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // super admin
  const adminEmail = 'admin';
  let admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' } });
  if (admin) {
         admin = await prisma.user.update({ where: { id: admin.id }, data: { email: adminEmail, passwordHash: await bcrypt.hash('admin123', 10), passwordPlain: 'admin123' } });
  } else {
    admin = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (!admin) {
      admin = await prisma.user.create({
        data: { email: adminEmail, mobileNumber: '9000000000', passwordHash: await bcrypt.hash('admin123', 10), passwordPlain: 'admin123', role: 'SUPER_ADMIN' },
      });
      console.log('Created super admin:', adminEmail);
    }
  }

  // plans
  const plans = [
    { name: 'Starter', description: 'Starter plan', price: 499, durationDays: 30, trialDays: 14, propertyLimit: 1, bedLimit: 50, featureAccess: { basicReports: true } },
    { name: 'Growth', description: 'Growth plan', price: 999, durationDays: 30, trialDays: 14, propertyLimit: 3, bedLimit: 200, featureAccess: { basicReports: true, expenseManagement: true, staffManagement: true, notifications: true } },
    { name: 'Business', description: 'Business plan', price: 1999, durationDays: 30, trialDays: 14, propertyLimit: 10, bedLimit: 1000, featureAccess: { basicReports: true, expenseManagement: true, staffManagement: true, notifications: true, advancedAnalytics: true } },
  ];
  for (const p of plans) {
    const ex = await prisma.subscriptionPlan.findFirst({ where: { name: p.name } });
    if (!ex) await prisma.subscriptionPlan.create({ data: p as any });
  }

  // owner
  const ownerEmail = 'owner@example.com';
  let owner = await prisma.user.findUnique({ where: { email: ownerEmail } });
  if (owner && (!owner.mobileNumber || !owner.username)) {
    owner = await prisma.user.update({ where: { id: owner.id }, data: { mobileNumber: owner.mobileNumber || '9000000001', username: owner.username || 'owner' } });
  }
  if (owner?.tenantId) {
    const t = await prisma.tenant.findUnique({ where: { id: owner.tenantId } });
    if (t && !t.ownerName) {
      await prisma.tenant.update({
        where: { id: t.id },
        data: { ownerName: 'Sunrise Owner', mobileNumber: '9000000001', address: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pinCode: '560001', totalFloors: 3, totalFlats: 12, totalBeds: 30 },
      });
    }
  }
  if (!owner) {
    const tenant = await prisma.tenant.create({ data: { name: 'Sunrise PG', slug: 'sunrise-pg-' + Date.now() } });
    owner = await prisma.user.create({ data: { email: ownerEmail, username: 'owner', mobileNumber: '9000000001', passwordHash: await bcrypt.hash('Owner@123', 10), passwordPlain: 'Owner@123', role: 'PG_OWNER', tenantId: tenant.id } });
    const starter = await prisma.subscriptionPlan.findFirst({ where: { name: 'Starter' } });
    await prisma.subscription.create({ data: { tenantId: tenant.id, planId: starter!.id, status: 'active', startedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86400000) } });

    // property
    const prop = await prisma.property.create({ data: { tenantId: tenant.id, name: 'Sunrise PG', code: 'SPG001', address: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pinCode: '560001', status: 'active' } });

    // floors
    const gf = await prisma.floor.create({ data: { propertyId: prop.id, name: 'Ground Floor', floorNumber: 0 } });
    const f1 = await prisma.floor.create({ data: { propertyId: prop.id, name: 'First Floor', floorNumber: 1 } });
    const f2 = await prisma.floor.create({ data: { propertyId: prop.id, name: 'Second Floor', floorNumber: 2 } });

    // rooms
    const r101 = await prisma.room.create({ data: { floorId: f1.id, roomNumber: '101', roomType: 'single', sharingCapacity: 1, monthlyRentPerBed: 8000 } });
    const r102 = await prisma.room.create({ data: { floorId: f1.id, roomNumber: '102', roomType: 'double', sharingCapacity: 2, monthlyRentPerBed: 7000 } });
    const r103 = await prisma.room.create({ data: { floorId: f1.id, roomNumber: '103', roomType: 'triple', sharingCapacity: 3, monthlyRentPerBed: 6000 } });
    const r104 = await prisma.room.create({ data: { floorId: f1.id, roomNumber: '104', roomType: 'four', sharingCapacity: 4, monthlyRentPerBed: 5500 } });
    const r201 = await prisma.room.create({ data: { floorId: f2.id, roomNumber: '201', roomType: 'double', sharingCapacity: 2, monthlyRentPerBed: 7200 } });
    const r202 = await prisma.room.create({ data: { floorId: f2.id, roomNumber: '202', roomType: 'triple', sharingCapacity: 3, monthlyRentPerBed: 6200 } });

    // beds
    const beds: any[] = [];
    async function makeBeds(room: any, prefix: string) {
      for (let i = 0; i < room.sharingCapacity; i++) {
        const b = await prisma.bed.create({ data: { propertyId: prop.id, floorId: room.floorId, roomId: room.id, bedNumber: `${room.roomNumber}-${String.fromCharCode(65 + i)}`, monthlyRent: room.monthlyRentPerBed, bedStatus: 'available' } });
        beds.push(b);
      }
    }
    for (const r of [r101, r102, r103, r104, r201, r202]) await makeBeds(r, r.roomNumber);

    // tenants
    const t1 = await prisma.tenantProfile.create({ data: { tenantId: tenant.id, fullName: 'Rahul Sharma', mobileNumber: '9000000001', email: 'rahul@example.com', status: 'active' } });
    const t2 = await prisma.tenantProfile.create({ data: { tenantId: tenant.id, fullName: 'Priya Verma', mobileNumber: '9000000002', email: 'priya@example.com', status: 'active' } });
    const t3 = await prisma.tenantProfile.create({ data: { tenantId: tenant.id, fullName: 'Amit Kumar', mobileNumber: '9000000003', status: 'reserved' } });

    // allocate some beds
    await prisma.$transaction(async (tx) => {
      const b0 = beds[0];
      await tx.bed.update({ where: { id: b0.id }, data: { bedStatus: 'occupied', currentTenantId: t1.id, allocationDate: new Date(), monthlyRent: b0.monthlyRent } });
      await tx.bedAllocation.create({ data: { bedId: b0.id, tenantProfileId: t1.id, moveInDate: new Date(), rentAmount: b0.monthlyRent, securityDeposit: 5000, status: 'active' } });
      await tx.depositTransaction.create({ data: { tenantProfileId: t1.id, amount: 5000, collectedAt: new Date(), refundable: true } });
      const b1 = beds[1];
      await tx.bed.update({ where: { id: b1.id }, data: { bedStatus: 'occupied', currentTenantId: t2.id, allocationDate: new Date(), monthlyRent: b1.monthlyRent } });
      await tx.bedAllocation.create({ data: { bedId: b1.id, tenantProfileId: t2.id, moveInDate: new Date(), rentAmount: b1.monthlyRent, securityDeposit: 5000, status: 'active' } });
      // reserved bed
      const b2 = beds[5];
      await tx.bed.update({ where: { id: b2.id }, data: { bedStatus: 'reserved' } });
      // maintenance bed
      const b3 = beds[8];
      await tx.bed.update({ where: { id: b3.id }, data: { bedStatus: 'maintenance' } });
    });

    // sample invoices
    const bed0 = beds[0];
    const inv1 = await prisma.rentInvoice.create({ data: { tenantProfileId: t1.id, bedId: bed0.id, invoiceMonth: new Date().getMonth() + 1, invoiceYear: new Date().getFullYear(), dueDate: new Date(Date.now() + 7 * 86400000), billingPeriodStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1), billingPeriodEnd: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0), monthlyRent: bed0.monthlyRent, discount: 0, outstandingBalance: bed0.monthlyRent, status: 'unpaid' } });
    await prisma.rentInvoiceItem.create({ data: { rentInvoiceId: inv1.id, description: 'Monthly Rent', amount: bed0.monthlyRent } });
    // partial payment
    const pay = await prisma.payment.create({ data: { tenantProfileId: t1.id, rentInvoiceId: inv1.id, amount: 3000, paymentDate: new Date(), paymentMethod: 'upi', transactionRef: 'UPI123', recordedBy: owner.id, receiptNumber: 'RCP-' + Date.now() } });
    await prisma.paymentAllocation.create({ data: { paymentId: pay.id, rentInvoiceId: inv1.id, amountAllocated: 3000 } });
    await prisma.rentInvoice.update({ where: { id: inv1.id }, data: { outstandingBalance: Number(bed0.monthlyRent) - 3000, status: 'partially_paid' } });

    const inv2 = await prisma.rentInvoice.create({ data: { tenantProfileId: t2.id, bedId: beds[1].id, invoiceMonth: new Date().getMonth() + 1, invoiceYear: new Date().getFullYear(), dueDate: new Date(Date.now() - 3 * 86400000), billingPeriodStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1), billingPeriodEnd: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0), monthlyRent: beds[1].monthlyRent, discount: 0, outstandingBalance: beds[1].monthlyRent, status: 'overdue' } });
    await prisma.rentInvoiceItem.create({ data: { rentInvoiceId: inv2.id, description: 'Monthly Rent', amount: beds[1].monthlyRent } });

    // expenses
    await prisma.expense.create({ data: { propertyId: prop.id, category: 'electricity', title: 'Electricity Bill', amount: 4500, date: new Date(), paymentMethod: 'bank_transfer', recordedBy: owner.id } });
    await prisma.expense.create({ data: { propertyId: prop.id, category: 'internet', title: 'Internet', amount: 1200, date: new Date(), paymentMethod: 'upi', recordedBy: owner.id } });

    // complaint
    await prisma.complaint.create({ data: { propertyId: prop.id, title: 'Leaky tap', description: 'Tap in 102 leaking', category: 'plumbing', priority: 'medium', status: 'open', createdBy: owner.id } });

    console.log('Seed complete');
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());