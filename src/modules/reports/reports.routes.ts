import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { ok } from '../../utils/response';

const router = Router();
router.use(authenticate);

router.get('/occupancy', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const props = await prisma.property.findMany({ where: tid ? { tenantId: tid } : {} });
    const ids = props.map((p) => p.id);
    const beds = await prisma.bed.findMany({ where: { propertyId: { in: ids } } });
    const byProperty = props.map((p) => {
      const pb = beds.filter((b) => b.propertyId === p.id);
      return { propertyId: p.id, name: p.name, total: pb.length, occupied: pb.filter((b) => b.bedStatus === 'occupied').length, vacant: pb.filter((b) => b.bedStatus === 'available').length, reserved: pb.filter((b) => b.bedStatus === 'reserved').length, maintenance: pb.filter((b) => b.bedStatus === 'maintenance').length };
    });
    ok(res, { total: beds.length, occupied: beds.filter((b) => b.bedStatus === 'occupied').length, vacant: beds.filter((b) => b.bedStatus === 'available').length, reserved: beds.filter((b) => b.bedStatus === 'reserved').length, maintenance: beds.filter((b) => b.bedStatus === 'maintenance').length, byProperty });
  } catch (e) { next(e); }
});

router.get('/revenue', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = tid ? { tenantProfile: { tenantId: tid } } : {};
    const invoices = await prisma.rentInvoice.findMany({ where });
    const payments = await prisma.payment.findMany({ where: tid ? { tenantProfile: { tenantId: tid } } : {} });
    const billed = invoices.reduce((s, i) => s + Number(i.monthlyRent) - Number(i.discount), 0);
    const collected = payments.reduce((s, p) => s + Number(p.amount), 0);
    const outstanding = invoices.reduce((s, i) => s + Number(i.outstandingBalance), 0);
    ok(res, { billed, collected, outstanding, invoiceCount: invoices.length, paymentCount: payments.length });
  } catch (e) { next(e); }
});

router.get('/expenses', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = tid ? { property: { tenantId: tid } } : {};
    const expenses = await prisma.expense.findMany({ where });
    const total = expenses.reduce((s, e) => s + Number(e.amount), 0);
    const byCategory: Record<string, number> = {};
    for (const e of expenses) byCategory[e.category] = (byCategory[e.category] || 0) + Number(e.amount);
    ok(res, { total, byCategory, count: expenses.length });
  } catch (e) { next(e); }
});

export default router;