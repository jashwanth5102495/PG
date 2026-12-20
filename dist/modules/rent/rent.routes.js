"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const validate_1 = require("../../middleware/validate");
const response_1 = require("../../utils/response");
const errors_1 = require("../../utils/errors");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
// Generate monthly invoice for a tenant
const genSchema = zod_1.z.object({
    tenantProfileId: zod_1.z.string(),
    bedId: zod_1.z.string(),
    month: zod_1.z.number().int().min(1).max(12),
    year: zod_1.z.number().int(),
    monthlyRent: zod_1.z.number().min(0),
    discount: zod_1.z.number().min(0).default(0),
    dueDate: zod_1.z.string(),
});
router.post('/invoices', (0, validate_1.validate)(genSchema), async (req, res, next) => {
    try {
        const t = await db_1.prisma.tenantProfile.findUnique({ where: { id: req.body.tenantProfileId } });
        if (!t)
            throw new errors_1.NotFoundError('Tenant not found');
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && t.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        // unique per tenant/month/year
        const existing = await db_1.prisma.rentInvoice.findFirst({ where: { tenantProfileId: t.id, invoiceMonth: req.body.month, invoiceYear: req.body.year } });
        if (existing)
            throw new errors_1.AppError('Invoice already exists for this period', 409, 'DUPLICATE_INVOICE');
        const periodStart = new Date(req.body.year, req.body.month - 1, 1);
        const periodEnd = new Date(req.body.year, req.body.month, 0);
        const invoice = await db_1.prisma.rentInvoice.create({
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
        await db_1.prisma.rentInvoiceItem.create({ data: { rentInvoiceId: invoice.id, description: 'Monthly Rent', amount: req.body.monthlyRent } });
        if (req.body.discount > 0)
            await db_1.prisma.rentInvoiceItem.create({ data: { rentInvoiceId: invoice.id, description: 'Discount', amount: -req.body.discount } });
        (0, response_1.created)(res, invoice);
    }
    catch (e) {
        next(e);
    }
});
router.get('/invoices', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.tenantProfile = { tenantId: tid };
        if (req.query.status)
            where.status = req.query.status;
        if (req.query.tenantProfileId)
            where.tenantProfileId = req.query.tenantProfileId;
        const invoices = await db_1.prisma.rentInvoice.findMany({ where, include: { tenantProfile: true, items: true, payments: true }, orderBy: { createdAt: 'desc' } });
        (0, response_1.ok)(res, invoices);
    }
    catch (e) {
        next(e);
    }
});
router.get('/invoices/:id', async (req, res, next) => {
    try {
        const inv = await db_1.prisma.rentInvoice.findUnique({ where: { id: req.params.id }, include: { tenantProfile: true, items: true, payments: { include: { allocations: true } } } });
        if (!inv)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && inv.tenantProfile.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        (0, response_1.ok)(res, inv);
    }
    catch (e) {
        next(e);
    }
});
// Record payment against invoice
const paySchema = zod_1.z.object({
    tenantProfileId: zod_1.z.string(),
    rentInvoiceId: zod_1.z.string().optional(),
    amount: zod_1.z.number().min(0.01),
    paymentDate: zod_1.z.string().optional(),
    paymentMethod: zod_1.z.string(),
    transactionRef: zod_1.z.string().optional(),
    notes: zod_1.z.string().optional(),
});
router.post('/payments', (0, validate_1.validate)(paySchema), async (req, res, next) => {
    try {
        const t = await db_1.prisma.tenantProfile.findUnique({ where: { id: req.body.tenantProfileId } });
        if (!t)
            throw new errors_1.NotFoundError('Tenant not found');
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && t.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const invoice = req.body.rentInvoiceId ? await db_1.prisma.rentInvoice.findUnique({ where: { id: req.body.rentInvoiceId } }) : null;
        if (req.body.rentInvoiceId && !invoice)
            throw new errors_1.NotFoundError('Invoice not found');
        const payment = await db_1.prisma.$transaction(async (tx) => {
            const p = await tx.payment.create({
                data: {
                    tenantProfileId: t.id,
                    rentInvoiceId: req.body.rentInvoiceId || null,
                    amount: req.body.amount,
                    paymentDate: req.body.paymentDate ? new Date(req.body.paymentDate) : new Date(),
                    paymentMethod: req.body.paymentMethod,
                    transactionRef: req.body.transactionRef,
                    notes: req.body.notes,
                    recordedBy: req.user.id,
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
                if (outstanding <= 0)
                    status = 'paid';
                else if (paid > 0)
                    status = 'partially_paid';
                // overdue check
                if (status !== 'paid' && new Date() > invoice.dueDate)
                    status = 'overdue';
                await tx.rentInvoice.update({ where: { id: invoice.id }, data: { outstandingBalance: outstanding, status } });
                await tx.tenantProfile.update({ where: { id: t.id }, data: { outstandingRent: outstanding } });
            }
            return p;
        });
        (0, response_1.created)(res, payment);
    }
    catch (e) {
        next(e);
    }
});
router.get('/overdue', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = { status: { in: ['unpaid', 'partially_paid', 'overdue'] }, dueDate: { lt: new Date() } };
        if (tid)
            where.tenantProfile = { tenantId: tid };
        const invoices = await db_1.prisma.rentInvoice.findMany({ where, include: { tenantProfile: true } });
        (0, response_1.ok)(res, invoices);
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
