"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const response_1 = require("../../utils/response");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
router.get('/occupancy', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const props = await db_1.prisma.property.findMany({ where: tid ? { tenantId: tid } : {} });
        const ids = props.map((p) => p.id);
        const beds = await db_1.prisma.bed.findMany({ where: { propertyId: { in: ids } } });
        const byProperty = props.map((p) => {
            const pb = beds.filter((b) => b.propertyId === p.id);
            return { propertyId: p.id, name: p.name, total: pb.length, occupied: pb.filter((b) => b.bedStatus === 'occupied').length, vacant: pb.filter((b) => b.bedStatus === 'available').length, reserved: pb.filter((b) => b.bedStatus === 'reserved').length, maintenance: pb.filter((b) => b.bedStatus === 'maintenance').length };
        });
        (0, response_1.ok)(res, { total: beds.length, occupied: beds.filter((b) => b.bedStatus === 'occupied').length, vacant: beds.filter((b) => b.bedStatus === 'available').length, reserved: beds.filter((b) => b.bedStatus === 'reserved').length, maintenance: beds.filter((b) => b.bedStatus === 'maintenance').length, byProperty });
    }
    catch (e) {
        next(e);
    }
});
router.get('/revenue', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = tid ? { tenantProfile: { tenantId: tid } } : {};
        const invoices = await db_1.prisma.rentInvoice.findMany({ where });
        const payments = await db_1.prisma.payment.findMany({ where: tid ? { tenantProfile: { tenantId: tid } } : {} });
        const billed = invoices.reduce((s, i) => s + Number(i.monthlyRent) - Number(i.discount), 0);
        const collected = payments.reduce((s, p) => s + Number(p.amount), 0);
        const outstanding = invoices.reduce((s, i) => s + Number(i.outstandingBalance), 0);
        (0, response_1.ok)(res, { billed, collected, outstanding, invoiceCount: invoices.length, paymentCount: payments.length });
    }
    catch (e) {
        next(e);
    }
});
router.get('/expenses', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = tid ? { property: { tenantId: tid } } : {};
        const expenses = await db_1.prisma.expense.findMany({ where });
        const total = expenses.reduce((s, e) => s + Number(e.amount), 0);
        const byCategory = {};
        for (const e of expenses)
            byCategory[e.category] = (byCategory[e.category] || 0) + Number(e.amount);
        (0, response_1.ok)(res, { total, byCategory, count: expenses.length });
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
