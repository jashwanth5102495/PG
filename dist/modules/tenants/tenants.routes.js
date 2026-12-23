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
const emptyToUndefined = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const createSchema = zod_1.z.object({
    fullName: zod_1.z.string().trim().min(2),
    gender: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    dateOfBirth: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    mobileNumber: zod_1.z.string().trim().min(8),
    email: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().email().optional()),
    permanentAddress: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    emergencyContact: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    guardianContact: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    occupation: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    description: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    identityDocumentType: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    identityDocumentNumber: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    aadharNumber: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    aadharPhotoPath: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    passportPhotoPath: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    moveInDate: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    agreementStartDate: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    agreementEndDate: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    noticePeriodDays: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().int().optional()),
    status: zod_1.z.string().default('active'),
    // bed allocation is required when creating a tenant
    bedId: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().min(1, 'Bed is required')),
    rentAmount: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    feeAmount: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    securityDeposit: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
    notes: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
});
const bedInclude = {
    currentBed: {
        include: { room: { include: { flat: true } }, flat: true, floor: true, property: true },
    },
};
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.tenantId = tid;
        if (req.query.status)
            where.status = req.query.status;
        const tenants = await db_1.prisma.tenantProfile.findMany({ where, include: bedInclude, orderBy: { createdAt: 'desc' } });
        (0, response_1.ok)(res, tenants);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        if (!tid)
            throw new errors_1.ForbiddenError('tenantId required');
        const body = { ...req.body };
        const { bedId, rentAmount, securityDeposit, notes, feeAmount, ...rest } = body;
        const data = { ...rest, tenantId: tid, feeAmount: feeAmount ?? 0 };
        if (data.dateOfBirth)
            data.dateOfBirth = new Date(data.dateOfBirth);
        if (data.moveInDate)
            data.moveInDate = new Date(data.moveInDate);
        if (data.agreementStartDate)
            data.agreementStartDate = new Date(data.agreementStartDate);
        if (data.agreementEndDate)
            data.agreementEndDate = new Date(data.agreementEndDate);
        if (data.aadharNumber && !data.identityDocumentNumber)
            data.identityDocumentNumber = data.aadharNumber;
        if (data.aadharNumber && !data.identityDocumentType)
            data.identityDocumentType = 'aadhaar';
        delete data.aadharNumber;
        delete data.bedId;
        delete data.rentAmount;
        delete data.securityDeposit;
        delete data.notes;
        delete data.status;
        delete data.occupation;
        delete data.description;
        if (bedId) {
            const bed = await db_1.prisma.bed.findUnique({ where: { id: bedId } });
            if (!bed)
                throw new errors_1.NotFoundError('Bed not found');
            const prop = await db_1.prisma.property.findUnique({ where: { id: bed.propertyId } });
            if (!prop || prop.tenantId !== tid)
                throw new errors_1.ForbiddenError();
            if (bed.bedStatus !== 'available' && bed.bedStatus !== 'reserved')
                throw new errors_1.ConflictError('Bed is not available');
            const moveIn = data.moveInDate || new Date();
            const rent = rentAmount ?? feeAmount ?? Number(bed.monthlyRent);
            const dep = securityDeposit ?? 0;
            if (feeAmount === undefined)
                data.feeAmount = rent;
            const result = await db_1.prisma.$transaction(async (tx) => {
                const tenant = await tx.tenantProfile.create({ data: { ...data, status: 'active', moveInDate: moveIn } });
                await tx.bed.update({
                    where: { id: bed.id },
                    data: { bedStatus: 'occupied', currentTenantId: tenant.id, allocationDate: moveIn, monthlyRent: rent },
                });
                await tx.bedAllocation.create({
                    data: { bedId: bed.id, tenantProfileId: tenant.id, moveInDate: moveIn, rentAmount: rent, securityDeposit: dep, status: 'active', notes },
                });
                if (dep > 0) {
                    await tx.depositTransaction.create({
                        data: { tenantProfileId: tenant.id, amount: dep, collectedAt: new Date(), refundable: true },
                    });
                }
                return tx.tenantProfile.findUnique({ where: { id: tenant.id }, include: bedInclude });
            });
            return (0, response_1.created)(res, result, 'Tenant added and bed allocated');
        }
        const t = await db_1.prisma.tenantProfile.create({ data, include: bedInclude });
        (0, response_1.created)(res, t, 'Tenant added');
    }
    catch (e) {
        next(e);
    }
});
router.get('/:id', async (req, res, next) => {
    try {
        const t = await db_1.prisma.tenantProfile.findUnique({ where: { id: req.params.id }, include: { ...bedInclude, allocations: true, invoices: true, payments: true } });
        if (!t)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && t.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        (0, response_1.ok)(res, t);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/:id', async (req, res, next) => {
    try {
        const t = await db_1.prisma.tenantProfile.findUnique({ where: { id: req.params.id } });
        if (!t)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && t.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const data = { ...req.body };
        if (data.dateOfBirth)
            data.dateOfBirth = new Date(data.dateOfBirth);
        if (data.moveInDate)
            data.moveInDate = new Date(data.moveInDate);
        if (data.agreementStartDate)
            data.agreementStartDate = new Date(data.agreementStartDate);
        if (data.agreementEndDate)
            data.agreementEndDate = new Date(data.agreementEndDate);
        if (data.email === '')
            delete data.email;
        const updated = await db_1.prisma.tenantProfile.update({ where: { id: req.params.id }, data, include: bedInclude });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
// checkout
router.post('/:id/check-out', async (req, res, next) => {
    try {
        const t = await db_1.prisma.tenantProfile.findUnique({ where: { id: req.params.id } });
        if (!t)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && t.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const { moveOutDate, deductions } = req.body;
        const alloc = await db_1.prisma.bedAllocation.findFirst({ where: { tenantProfileId: t.id, status: 'active' } });
        const bed = alloc ? await db_1.prisma.bed.findUnique({ where: { id: alloc.bedId } }) : null;
        const result = await db_1.prisma.$transaction(async (tx) => {
            if (alloc)
                await tx.bedAllocation.update({ where: { id: alloc.id }, data: { status: 'completed' } });
            if (bed)
                await tx.bed.update({ where: { id: bed.id }, data: { bedStatus: 'available', currentTenantId: null, availabilityDate: new Date(moveOutDate || new Date()) } });
            await tx.tenantProfile.update({ where: { id: t.id }, data: { status: 'checked_out' } });
            const deposits = await tx.depositTransaction.findMany({ where: { tenantProfileId: t.id, refunded: false } });
            const totalDep = deposits.reduce((s, d) => s + Number(d.amount), 0);
            const ded = (deductions || []).reduce((s, x) => s + Number(x.amount || 0), 0);
            const refund = Math.max(0, totalDep - ded);
            for (const d of deposits)
                await tx.depositTransaction.update({ where: { id: d.id }, data: { refunded: true, refundedAt: new Date(), deductionReason: JSON.stringify(deductions || []) } });
            await tx.tenantNotice.create({ data: { tenantProfileId: t.id, noticeDate: new Date(), intendedMoveOut: new Date(moveOutDate || new Date()), actualMoveOut: new Date(moveOutDate || new Date()), rentSettled: true, depositRefunded: true, deductions: deductions || [] } });
            return { refund, totalDep, deductions: ded };
        });
        (0, response_1.ok)(res, result, 'Checked out');
    }
    catch (e) {
        next(e);
    }
});
// Delete a tenant profile (and free its bed).
router.delete('/:id', async (req, res, next) => {
    try {
        const id = req.params.id;
        const t = await db_1.prisma.tenantProfile.findUnique({ where: { id }, include: { currentBed: true, invoices: true } });
        if (!t)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && t.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        // Block deletion while there are pending dues.
        const pendingDue = (t.invoices || []).reduce((s, inv) => {
            if (['unpaid', 'partially_paid', 'overdue'].includes(String(inv.status))) {
                return s + Number(inv.outstandingBalance || 0);
            }
            return s;
        }, 0) + Number(t.outstandingRent || 0);
        if (pendingDue > 0) {
            throw new errors_1.AppError(`Clear pending dues (₹${pendingDue.toLocaleString('en-IN')}) before deleting this tenant`, 400);
        }
        await db_1.prisma.$transaction(async (tx) => {
            if (t.currentBed) {
                await tx.bed.update({
                    where: { id: t.currentBed.id },
                    data: { bedStatus: 'available', currentTenantId: null, availabilityDate: new Date() },
                });
            }
            await tx.bedAllocation.updateMany({ where: { tenantProfileId: id, status: 'active' }, data: { status: 'completed' } });
            await tx.tenantProfile.delete({ where: { id } });
        });
        (0, response_1.ok)(res, null, 'Tenant deleted');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
