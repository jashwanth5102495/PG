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
    bedNumber: zod_1.z.string().trim().min(1).optional(),
    monthlyRent: zod_1.z.coerce.number().min(0).optional(),
    bedStatus: zod_1.z.string().default('available'),
});
async function checkRoomAccess(req, roomId) {
    const room = await db_1.prisma.room.findUnique({ where: { id: roomId } });
    if (!room)
        throw new errors_1.NotFoundError('Room not found');
    const floor = await db_1.prisma.floor.findUnique({ where: { id: room.floorId } });
    const prop = floor ? await db_1.prisma.property.findUnique({ where: { id: floor.propertyId } }) : null;
    const tid = (0, auth_1.resolveTenantId)(req);
    if (tid && prop?.tenantId !== tid)
        throw new errors_1.ForbiddenError();
    return { room, floor, prop };
}
async function checkFlatAccess(req, flatId) {
    const flat = await db_1.prisma.flat.findUnique({ where: { id: flatId } });
    if (!flat)
        throw new errors_1.NotFoundError('Flat not found');
    const floor = await db_1.prisma.floor.findUnique({ where: { id: flat.floorId } });
    const prop = floor ? await db_1.prisma.property.findUnique({ where: { id: floor.propertyId } }) : null;
    const tid = (0, auth_1.resolveTenantId)(req);
    if (tid && prop?.tenantId !== tid)
        throw new errors_1.ForbiddenError();
    return { flat, floor, prop };
}
router.get('/rooms/:roomId/beds', async (req, res, next) => {
    try {
        await checkRoomAccess(req, req.params.roomId);
        const beds = await db_1.prisma.bed.findMany({ where: { roomId: req.params.roomId } });
        (0, response_1.ok)(res, beds);
    }
    catch (e) {
        next(e);
    }
});
router.post('/rooms/:roomId/beds', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const { room, floor, prop } = await checkRoomAccess(req, req.params.roomId);
        const existing = await db_1.prisma.bed.findMany({ where: { roomId: room.id }, select: { bedNumber: true } });
        const used = new Set(existing.map((b) => b.bedNumber));
        let bedNumber = req.body.bedNumber;
        if (!bedNumber) {
            let n = existing.length + 1;
            while (used.has(`${room.roomNumber}-${n}`))
                n += 1;
            bedNumber = `${room.roomNumber}-${n}`;
        }
        if (used.has(bedNumber))
            throw new errors_1.ConflictError('A bed with this number already exists in the room');
        // Owners add beds directly: grow the room capacity when needed.
        if (existing.length >= room.sharingCapacity) {
            await db_1.prisma.room.update({ where: { id: room.id }, data: { sharingCapacity: existing.length + 1 } });
        }
        const bed = await db_1.prisma.bed.create({
            data: {
                bedNumber,
                monthlyRent: req.body.monthlyRent ?? room.monthlyRentPerBed,
                bedStatus: req.body.bedStatus || 'available',
                propertyId: prop.id,
                floorId: floor.id,
                roomId: room.id,
            },
        });
        (0, response_1.created)(res, bed, 'Bed added');
    }
    catch (e) {
        next(e);
    }
});
// Add a bed directly to a flat (no room needed)
router.post('/flats/:flatId/beds', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const { flat, floor, prop } = await checkFlatAccess(req, req.params.flatId);
        const existing = await db_1.prisma.bed.findMany({ where: { flatId: flat.id, roomId: null }, select: { bedNumber: true } });
        const used = new Set(existing.map((b) => b.bedNumber));
        const base = (flat.number || flat.name).trim().replace(/\s+/g, '-');
        let bedNumber = req.body.bedNumber;
        if (!bedNumber) {
            let n = existing.length + 1;
            while (used.has(`${base}-${n}`))
                n += 1;
            bedNumber = `${base}-${n}`;
        }
        if (used.has(bedNumber))
            throw new errors_1.ConflictError('A bed with this number already exists in the flat');
        const bed = await db_1.prisma.bed.create({
            data: {
                bedNumber,
                monthlyRent: req.body.monthlyRent ?? 0,
                bedStatus: req.body.bedStatus || 'available',
                propertyId: prop.id,
                floorId: floor.id,
                flatId: flat.id,
                roomId: null,
            },
        });
        (0, response_1.created)(res, bed, 'Bed added');
    }
    catch (e) {
        next(e);
    }
});
const updateBedSchema = zod_1.z.object({
    bedNumber: zod_1.z.string().trim().min(1).optional(),
    monthlyRent: zod_1.z.coerce.number().min(0).optional(),
    bedStatus: zod_1.z.enum(['available', 'reserved', 'maintenance', 'inactive']).optional(),
});
async function checkBedAccess(req, bedId) {
    const bed = await db_1.prisma.bed.findUnique({ where: { id: bedId } });
    if (!bed)
        throw new errors_1.NotFoundError('Bed not found');
    const prop = await db_1.prisma.property.findUnique({ where: { id: bed.propertyId } });
    const tid = (0, auth_1.resolveTenantId)(req);
    if (tid && prop?.tenantId !== tid)
        throw new errors_1.ForbiddenError();
    return bed;
}
// Edit bed label, rent or status (not allowed while a tenant is on the bed)
router.patch('/beds/:id', (0, validate_1.validate)(updateBedSchema), async (req, res, next) => {
    try {
        const id = req.params.id;
        const bed = await checkBedAccess(req, id);
        if (bed.bedStatus === 'occupied' && (req.body.bedNumber || req.body.bedStatus)) {
            throw new errors_1.ConflictError('This bed is allotted to a tenant. Remove the tenant first.');
        }
        if (req.body.bedNumber && req.body.bedNumber !== bed.bedNumber) {
            const clash = bed.roomId
                ? await db_1.prisma.bed.findFirst({ where: { roomId: bed.roomId, bedNumber: req.body.bedNumber, NOT: { id } } })
                : await db_1.prisma.bed.findFirst({ where: { flatId: bed.flatId, roomId: null, bedNumber: req.body.bedNumber, NOT: { id } } });
            if (clash)
                throw new errors_1.ConflictError('A bed with this number already exists in the room or flat');
        }
        const updated = await db_1.prisma.bed.update({
            where: { id },
            data: {
                ...(req.body.bedNumber !== undefined ? { bedNumber: req.body.bedNumber } : {}),
                ...(req.body.monthlyRent !== undefined ? { monthlyRent: req.body.monthlyRent } : {}),
                ...(req.body.bedStatus !== undefined ? { bedStatus: req.body.bedStatus } : {}),
            },
            include: { room: { include: { flat: true } }, flat: true, floor: true, property: true, currentTenant: true },
        });
        (0, response_1.ok)(res, updated, 'Bed updated');
    }
    catch (e) {
        next(e);
    }
});
// Remove the tenant from a bed: end the active allocation and mark tenant checked out
router.post('/beds/:id/remove-tenant', async (req, res, next) => {
    try {
        const id = req.params.id;
        const bed = await db_1.prisma.bed.findUnique({ where: { id } });
        if (!bed)
            throw new errors_1.NotFoundError('Bed not found');
        const prop = await db_1.prisma.property.findUnique({ where: { id: bed.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        if (!bed.currentTenantId)
            throw new errors_1.AppError('This bed has no tenant', 400);
        const tenantId = bed.currentTenantId;
        const now = new Date();
        await db_1.prisma.$transaction(async (tx) => {
            await tx.bedAllocation.updateMany({
                where: { bedId: id, tenantProfileId: tenantId, status: 'active' },
                data: { status: 'completed' },
            });
            await tx.bed.update({
                where: { id },
                data: { bedStatus: 'available', currentTenantId: null, availabilityDate: now },
            });
            await tx.tenantProfile.update({
                where: { id: tenantId },
                data: { status: 'checked_out' },
            });
        });
        (0, response_1.ok)(res, null, 'Tenant removed from bed');
    }
    catch (e) {
        next(e);
    }
});
router.delete('/beds/:id', async (req, res, next) => {
    try {
        const bed = await db_1.prisma.bed.findUnique({ where: { id: req.params.id } });
        if (!bed)
            throw new errors_1.NotFoundError('Bed not found');
        const prop = await db_1.prisma.property.findUnique({ where: { id: bed.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        if (bed.bedStatus === 'occupied' || bed.bedStatus === 'reserved') {
            throw new errors_1.ConflictError('This bed is occupied or reserved. Move the tenant first.');
        }
        const history = await db_1.prisma.bedAllocation.count({ where: { bedId: bed.id } });
        const invoices = await db_1.prisma.rentInvoice.count({ where: { bedId: bed.id } });
        if (history > 0 || invoices > 0) {
            throw new errors_1.ConflictError('This bed has past tenant or payment records, so it cannot be deleted.');
        }
        await db_1.prisma.bed.delete({ where: { id: bed.id } });
        (0, response_1.ok)(res, null, 'Bed deleted');
    }
    catch (e) {
        next(e);
    }
});
// Availability dashboard
router.get('/beds/availability', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.property = { tenantId: tid };
        if (req.query.propertyId)
            where.propertyId = req.query.propertyId;
        if (req.query.floorId)
            where.floorId = req.query.floorId;
        if (req.query.roomId)
            where.roomId = req.query.roomId;
        if (req.query.bedStatus)
            where.bedStatus = req.query.bedStatus;
        const beds = await db_1.prisma.bed.findMany({ where, include: { room: { include: { flat: true } }, flat: true, floor: true, property: true, currentTenant: true } });
        (0, response_1.ok)(res, beds);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/beds/:id/status', async (req, res, next) => {
    try {
        const bed = await db_1.prisma.bed.findUnique({ where: { id: req.params.id } });
        if (!bed)
            throw new errors_1.NotFoundError();
        const prop = await db_1.prisma.property.findUnique({ where: { id: bed.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        if (req.body.bedStatus === 'occupied' && bed.bedStatus !== 'available') {
            // allow only if same; else conflict
        }
        const updated = await db_1.prisma.bed.update({ where: { id: req.params.id }, data: { bedStatus: req.body.bedStatus } });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
// Allocate bed to tenant
const allocateSchema = zod_1.z.object({
    tenantProfileId: zod_1.z.string().optional(),
    newTenant: zod_1.z.object({
        fullName: zod_1.z.string().min(2),
        mobileNumber: zod_1.z.string().min(8),
        email: zod_1.z.string().email().optional(),
    }).optional(),
    moveInDate: zod_1.z.string(),
    rentAmount: zod_1.z.number().min(0),
    securityDeposit: zod_1.z.number().min(0).default(0),
    notes: zod_1.z.string().optional(),
});
router.post('/beds/:id/allocate', (0, validate_1.validate)(allocateSchema), async (req, res, next) => {
    try {
        const bed = await db_1.prisma.bed.findUnique({ where: { id: req.params.id } });
        if (!bed)
            throw new errors_1.NotFoundError('Bed not found');
        const prop = await db_1.prisma.property.findUnique({ where: { id: bed.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        if (bed.bedStatus !== 'available' && bed.bedStatus !== 'reserved')
            throw new errors_1.ConflictError('Bed not available for allocation');
        // resolve tenant
        let tenantId = req.body.tenantProfileId;
        if (!tenantId && req.body.newTenant) {
            const t = await db_1.prisma.tenantProfile.create({
                data: {
                    tenantId: prop.tenantId,
                    fullName: req.body.newTenant.fullName,
                    mobileNumber: req.body.newTenant.mobileNumber,
                    email: req.body.newTenant.email,
                    status: 'active',
                    moveInDate: new Date(req.body.moveInDate),
                },
            });
            tenantId = t.id;
        }
        if (!tenantId)
            throw new errors_1.AppError('tenantProfileId or newTenant required');
        // transaction: allocate
        const result = await db_1.prisma.$transaction(async (tx) => {
            // prevent double allocation
            const fresh = await tx.bed.findUnique({ where: { id: bed.id } });
            if (fresh?.currentTenantId)
                throw new errors_1.ConflictError('Bed already occupied');
            const tenant = await tx.tenantProfile.findUnique({ where: { id: tenantId } });
            if (!tenant)
                throw new errors_1.NotFoundError('Tenant not found');
            // update bed
            await tx.bed.update({
                where: { id: bed.id },
                data: { bedStatus: 'occupied', currentTenantId: tenantId, allocationDate: new Date(req.body.moveInDate), monthlyRent: req.body.rentAmount },
            });
            // allocation record
            const alloc = await tx.bedAllocation.create({
                data: {
                    bedId: bed.id,
                    tenantProfileId: tenantId,
                    moveInDate: new Date(req.body.moveInDate),
                    rentAmount: req.body.rentAmount,
                    securityDeposit: req.body.securityDeposit,
                    status: 'active',
                    notes: req.body.notes,
                },
            });
            // update tenant status
            await tx.tenantProfile.update({ where: { id: tenantId }, data: { status: 'active', moveInDate: new Date(req.body.moveInDate) } });
            // deposit
            if (req.body.securityDeposit > 0) {
                await tx.depositTransaction.create({
                    data: { tenantProfileId: tenantId, amount: req.body.securityDeposit, collectedAt: new Date(), refundable: true },
                });
            }
            return alloc;
        });
        (0, response_1.created)(res, result, 'Bed allocated');
    }
    catch (e) {
        next(e);
    }
});
// Transfer bed
const transferSchema = zod_1.z.object({
    newBedId: zod_1.z.string(),
    transferDate: zod_1.z.string(),
    reason: zod_1.z.string().optional(),
    rentAdjustment: zod_1.z.number().optional(),
});
router.post('/beds/:id/transfer', (0, validate_1.validate)(transferSchema), async (req, res, next) => {
    try {
        const oldBed = await db_1.prisma.bed.findUnique({ where: { id: req.params.id } });
        if (!oldBed || !oldBed.currentTenantId)
            throw new errors_1.AppError('Bed has no current tenant', 400);
        const newBed = await db_1.prisma.bed.findUnique({ where: { id: req.body.newBedId } });
        if (!newBed)
            throw new errors_1.NotFoundError('New bed not found');
        if (newBed.bedStatus !== 'available' && newBed.bedStatus !== 'reserved')
            throw new errors_1.ConflictError('New bed not available');
        const prop = await db_1.prisma.property.findUnique({ where: { id: oldBed.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const result = await db_1.prisma.$transaction(async (tx) => {
            const tenantId = oldBed.currentTenantId;
            // close old allocation
            await tx.bedAllocation.updateMany({ where: { bedId: oldBed.id, tenantProfileId: tenantId, status: 'active' }, data: { status: 'transferred' } });
            // mark old bed available
            await tx.bed.update({ where: { id: oldBed.id }, data: { bedStatus: 'available', currentTenantId: null, availabilityDate: new Date(req.body.transferDate) } });
            // occupy new bed
            await tx.bed.update({ where: { id: newBed.id }, data: { bedStatus: 'occupied', currentTenantId: tenantId, allocationDate: new Date(req.body.transferDate), monthlyRent: req.body.rentAdjustment ?? newBed.monthlyRent } });
            // new allocation
            const alloc = await tx.bedAllocation.create({
                data: { bedId: newBed.id, tenantProfileId: tenantId, moveInDate: new Date(req.body.transferDate), rentAmount: req.body.rentAdjustment ?? newBed.monthlyRent, securityDeposit: 0, status: 'active', notes: req.body.reason },
            });
            return alloc;
        });
        (0, response_1.created)(res, result, 'Transferred');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
