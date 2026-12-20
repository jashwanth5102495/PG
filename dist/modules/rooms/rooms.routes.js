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
    roomNumber: zod_1.z.string().trim().min(1),
    roomType: zod_1.z.string().min(1).default('custom'),
    sharingCapacity: zod_1.z.number().int().min(1).default(1),
    monthlyRentPerBed: zod_1.z.number().min(0).default(0),
    hasAttachedBathroom: zod_1.z.boolean().default(false),
    hasBalcony: zod_1.z.boolean().default(false),
    isAc: zod_1.z.boolean().default(true),
    amenities: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
    status: zod_1.z.string().default('active'),
});
const createFlatRoomSchema = zod_1.z.object({
    roomNumber: zod_1.z.string().trim().min(1),
    sharingCapacity: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().int().min(1).max(30).default(1)),
    monthlyRentPerBed: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).default(0)),
    roomType: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    description: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
});
async function checkFloorAccess(req, floorId) {
    const floor = await db_1.prisma.floor.findUnique({ where: { id: floorId } });
    if (!floor)
        throw new errors_1.NotFoundError('Floor not found');
    const prop = await db_1.prisma.property.findUnique({ where: { id: floor.propertyId } });
    const tid = (0, auth_1.resolveTenantId)(req);
    if (tid && prop?.tenantId !== tid)
        throw new errors_1.ForbiddenError();
    return floor;
}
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
router.get('/floors/:floorId/rooms', async (req, res, next) => {
    try {
        await checkFloorAccess(req, req.params.floorId);
        const rooms = await db_1.prisma.room.findMany({
            where: { floorId: req.params.floorId },
            include: { flat: true, beds: true },
        });
        (0, response_1.ok)(res, rooms);
    }
    catch (e) {
        next(e);
    }
});
router.post('/floors/:floorId/rooms', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        await checkFloorAccess(req, req.params.floorId);
        const room = await db_1.prisma.room.create({ data: { ...req.body, floorId: req.params.floorId } });
        (0, response_1.created)(res, room);
    }
    catch (e) {
        next(e);
    }
});
// Create a room inside a flat, with its beds, in one step
router.post('/flats/:flatId/rooms', (0, validate_1.validate)(createFlatRoomSchema), async (req, res, next) => {
    try {
        const flatId = req.params.flatId;
        const flat = await db_1.prisma.flat.findUnique({ where: { id: flatId } });
        if (!flat)
            throw new errors_1.NotFoundError('Flat not found');
        const floor = await db_1.prisma.floor.findUnique({ where: { id: flat.floorId } });
        if (!floor)
            throw new errors_1.NotFoundError('Floor not found');
        const prop = await db_1.prisma.property.findUnique({ where: { id: floor.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const capacity = req.body.sharingCapacity || 1;
        const rent = req.body.monthlyRentPerBed || 0;
        const roomNumber = req.body.roomNumber;
        const result = await db_1.prisma.$transaction(async (tx) => {
            const room = await tx.room.create({
                data: {
                    floorId: floor.id,
                    flatId: flat.id,
                    roomNumber,
                    roomType: req.body.roomType || `${capacity} sharing`,
                    sharingCapacity: capacity,
                    monthlyRentPerBed: rent,
                    description: req.body.description,
                },
            });
            for (let i = 0; i < capacity; i++) {
                await tx.bed.create({
                    data: {
                        propertyId: floor.propertyId,
                        floorId: floor.id,
                        roomId: room.id,
                        bedNumber: `${roomNumber}-${i + 1}`,
                        monthlyRent: rent,
                        bedStatus: 'available',
                    },
                });
            }
            return tx.room.findUnique({ where: { id: room.id }, include: { flat: true, beds: true } });
        });
        (0, response_1.created)(res, result, 'Room created');
    }
    catch (e) {
        next(e);
    }
});
router.get('/rooms/:id', async (req, res, next) => {
    try {
        await checkRoomAccess(req, req.params.id);
        const room = await db_1.prisma.room.findUnique({ where: { id: req.params.id }, include: { flat: true, beds: true } });
        (0, response_1.ok)(res, room);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/rooms/:id', async (req, res, next) => {
    try {
        const { room } = await checkRoomAccess(req, req.params.id);
        const data = { ...req.body };
        if (data.sharingCapacity !== undefined && data.sharingCapacity !== null && data.sharingCapacity !== '') {
            data.sharingCapacity = Number(data.sharingCapacity);
            const activeBeds = await db_1.prisma.bed.count({ where: { roomId: room.id, bedStatus: { in: ['occupied', 'reserved'] } } });
            if (data.sharingCapacity < activeBeds)
                throw new errors_1.AppError('Cannot reduce capacity below occupied/reserved beds', 400, 'CAPACITY_VIOLATION');
        }
        else {
            delete data.sharingCapacity;
        }
        if (data.monthlyRentPerBed !== undefined)
            data.monthlyRentPerBed = Number(data.monthlyRentPerBed);
        const updated = await db_1.prisma.room.update({ where: { id: req.params.id }, data, include: { flat: true, beds: true } });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.delete('/rooms/:id', async (req, res, next) => {
    try {
        const { room } = await checkRoomAccess(req, req.params.id);
        const busy = await db_1.prisma.bed.count({ where: { roomId: room.id, bedStatus: { in: ['occupied', 'reserved'] } } });
        if (busy > 0)
            throw new errors_1.ConflictError('This room has occupied or reserved beds. Move those tenants first.');
        await db_1.prisma.room.delete({ where: { id: room.id } });
        (0, response_1.ok)(res, null, 'Room deleted');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
