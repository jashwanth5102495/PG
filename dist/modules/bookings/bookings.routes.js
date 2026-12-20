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
const createSchema = zod_1.z.object({
    propertyId: zod_1.z.string(),
    bedId: zod_1.z.string(),
    tenantProfileId: zod_1.z.string().optional(),
    expectedMoveIn: zod_1.z.string(),
    reservationExpiry: zod_1.z.string(),
    bookingAmount: zod_1.z.number().min(0),
    notes: zod_1.z.string().optional(),
});
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.property = { tenantId: tid };
        if (req.query.status)
            where.status = req.query.status;
        const bookings = await db_1.prisma.booking.findMany({ where, include: { bed: true, property: true, tenantProfile: true } });
        (0, response_1.ok)(res, bookings);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const prop = await db_1.prisma.property.findUnique({ where: { id: req.body.propertyId } });
        if (!prop)
            throw new errors_1.NotFoundError('Property not found');
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const bed = await db_1.prisma.bed.findUnique({ where: { id: req.body.bedId } });
        if (!bed || bed.bedStatus !== 'available')
            throw new errors_1.ConflictError('Bed not available');
        // prevent overlapping active reservations
        const existing = await db_1.prisma.booking.findFirst({ where: { bedId: req.body.bedId, status: { in: ['pending', 'confirmed'] } } });
        if (existing)
            throw new errors_1.ConflictError('Bed already reserved');
        const booking = await db_1.prisma.booking.create({
            data: {
                propertyId: req.body.propertyId,
                bedId: req.body.bedId,
                tenantProfileId: req.body.tenantProfileId,
                expectedMoveIn: new Date(req.body.expectedMoveIn),
                reservationExpiry: new Date(req.body.reservationExpiry),
                bookingAmount: req.body.bookingAmount,
                notes: req.body.notes,
                status: 'pending',
            },
        });
        // mark bed reserved
        await db_1.prisma.bed.update({ where: { id: req.body.bedId }, data: { bedStatus: 'reserved' } });
        (0, response_1.created)(res, booking);
    }
    catch (e) {
        next(e);
    }
});
router.post('/:id/confirm', async (req, res, next) => {
    try {
        const b = await db_1.prisma.booking.findUnique({ where: { id: req.params.id } });
        if (!b)
            throw new errors_1.NotFoundError();
        const updated = await db_1.prisma.booking.update({ where: { id: req.params.id }, data: { status: 'confirmed' } });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.post('/:id/cancel', async (req, res, next) => {
    try {
        const b = await db_1.prisma.booking.findUnique({ where: { id: req.params.id } });
        if (!b)
            throw new errors_1.NotFoundError();
        await db_1.prisma.$transaction(async (tx) => {
            await tx.booking.update({ where: { id: b.id }, data: { status: 'cancelled' } });
            await tx.bed.update({ where: { id: b.bedId }, data: { bedStatus: 'available' } });
        });
        (0, response_1.ok)(res, null, 'Cancelled');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
