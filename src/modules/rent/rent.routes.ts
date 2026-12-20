import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError, AppError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

// Generate monthly invoice for a tenant
const genSchema = z.object({
  tenantProfileId: z.string(),
  bedId: z.string(),
  month: z.number().int().min(1).max(12),
  year: z.number().int(),
  monthlyRent: z.number().min(0),
  discount: z.number().min(0).default(0),
  dueDate: z.string(),
});

router.post('/invoices', validate(genSchema), async (req: AuthRequest, res, next) => {
  try {
    const t = await prisma.tenantProfile.findUnique({ where: { id: req.body.tenantProfileId } });
    if (!t) throw new NotFoundError('Tenant not found');
    const tid = resolveTenantId(req);
    if (tid && t.tenantId !== tid) throw new ForbiddenError();
    // unique per tenant/month/year
    const existing = await prisma.rentInvoice.findFirst({ where: { tenantProfileId: t.id, invoiceMonth: req.body.month, invoiceYear: req.body.year } });
    if (existing) throw new AppError('Invoice already exists for this period', 409, 'DUPLICATE_INVOICE');
    const periodStart = new Date(req.body.year, req.body.month - 1, 1);
    const periodEnd = new Date(req.body.year, req.body.month, 0);
    const invoice = await prisma.rentInvoice.create({
      data: {
        tenantProfileId: t.id,
        bedId: req.body.bedId,
        invoiceMonth: req.body.month,
        invoiceYear: req.body.year,
        dueDate: new Date(req.body.dueDate),
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        monthlyRent: req.body.monthlyRent,
        discount: req.body.discount || 0,
        outstandingBalance: req.body.monthlyRent - (req.body.discount || 0),
        status: 'unpaid',
      },
    });
    await prisma.rentInvoiceItem.create({ data: { rentInvoiceId: invoice.id, description: 'Monthly Rent', amount: req.body.monthlyRent } });
    if (req.body.discount > 0) await prisma.rentInvoiceItem.create({ data: { rentInvoiceId: invoice.id, description: 'Discount', amount: -req.body.discount } });
    created(res, invoice);
  } catch (e) { next(e); }
});

router.get('/invoices', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.tenantProfile = { tenantId: tid };
    if (req.query.status) where.status = req.query.status;
    if (req.query.tenantProfileId) where.tenantProfileId = req.query.tenantProfileId;
    const invoices = await prisma.rentInvoice.findMany({ where, include: { tenantProfile: true, items: true, payments: true }, orderBy: { createdAt: 'desc' } });
    ok(res, invoices);
  } catch (e) { next(e); }
});

router.get('/invoices/:id', async (req: AuthRequest, res, next) => {
  try {
    const inv = await prisma.rentInvoice.findUnique({ where: { id: req.params.id as string }, include: { tenantProfile: true, items: true, payments: { include: { allocations: true } } } });
    if (!inv) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && inv.tenantProfile.tenantId !== tid) throw new ForbiddenError();
    ok(res, inv);
  } catch (e) { next(e); }
});

// Record payment against invoice
const paySchema = z.object({
  tenantProfileId: z.string(),
  rentInvoiceId: z.string().optional(),
  amount: z.number().min(0.01),
  paymentDate: z.string().optional(),
  paymentMethod: z.string(),
  transactionRef: z.string().optional(),
  notes: z.string().optional(),
});

router.post('/payments', validate(paySchema), async (req: AuthRequest, res, next) => {
  try {
    const t = await prisma.tenantProfile.findUnique({ where: { id: req.body.tenantProfileId } });
    if (!t) throw new NotFoundError('Tenant not found');
    const tid = resolveTenantId(req);
    if (tid && t.tenantId !== tid) throw new ForbiddenError();
    const invoice = req.body.rentInvoiceId ? await prisma.rentInvoice.findUnique({ where: { id: req.body.rentInvoiceId } }) : null;
    if (req.body.rentInvoiceId && !invoice) throw new NotFoundError('Invoice not found');

    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({
        data: {
          tenantProfileId: t.id,
          rentInvoiceId: req.body.rentInvoiceId || null,
          amount: req.body.amount,
          paymentDate: req.body.paymentDate ? new Date(req.body.paymentDate) : new Date(),
          paymentMethod: req.body.paymentMethod,
          transactionRef: req.body.transactionRef,
          notes: req.body.notes,
          recordedBy: req.user!.id,
          receiptNumber: 'RCP-' + Date.now(),
        },
      });
      // allocate to invoice if provided
      if (invoice) {
        await tx.paymentAllocation.create({ data: { paymentId: p.id, rentInvoiceId: invoice.id, amountAllocated: req.body.amount } });
        // recompute outstanding
        const allocs = await tx.paymentAllocation.findMany({ where: { rentInvoiceId: invoice.id } });
        const paid = allocs.reduce((s, a) => s + Number(a.amountAllocated), 0);
        const total = Number(invoice.monthlyRent) - Number(invoice.discount);
        const outstanding = Math.max(0, total - paid);
        let status = 'unpaid';
        if (outstanding <= 0) status = 'paid';
        else if (paid > 0) status = 'partially_paid';
        // overdue check
        if (status !== 'paid' && new Date() > invoice.dueDate) status = 'overdue';
        await tx.rentInvoice.update({ where: { id: invoice.id }, data: { outstandingBalance: outstanding, status } });
        await tx.tenantProfile.update({ where: { id: t.id }, data: { outstandingRent: outstanding } });
      }
      return p;
    });
    created(res, payment);
  } catch (e) { next(e); }
});

router.get('/overdue', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = { status: { in: ['unpaid', 'partially_paid', 'overdue'] }, dueDate: { lt: new Date() } };
    if (tid) where.tenantProfile = { tenantId: tid };
    const invoices = await prisma.rentInvoice.findMany({ where, include: { tenantProfile: true } });
    ok(res, invoices);
  } catch (e) { next(e); }
});

export default router;