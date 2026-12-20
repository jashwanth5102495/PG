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
const createFloorSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(1),
    floorNumber: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().int().optional()),
    description: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    status: zod_1.z.string().default('active'),
});
const createFlatSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(1),
    number: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    description: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    status: zod_1.z.string().default('active'),
    sharingCapacity: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().int().min(0).max(30).optional()),
    monthlyRentPerBed: zod_1.z.preprocess((v) => (v === '' || v === null ? undefined : v), zod_1.z.coerce.number().min(0).optional()),
});
async function checkPropertyAccess(req, propertyId) {
    const prop = await db_1.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop)
        throw new errors_1.NotFoundError('Property not found');
    const tid = (0, auth_1.resolveTenantId)(req);
    if (tid && prop.tenantId !== tid)
        throw new errors_1.ForbiddenError();
    return prop;
}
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
router.get('/properties/:propertyId/floors', async (req, res, next) => {
    try {
        await checkPropertyAccess(req, req.params.propertyId);
        const floors = await db_1.prisma.floor.findMany({
            where: { propertyId: req.params.propertyId },
            include: {
                flats: {
                    orderBy: { createdAt: 'asc' },
                    include: { rooms: { include: { beds: true } }, beds: true },
                },
                rooms: { include: { beds: true } },
            },
            orderBy: { floorNumber: 'asc' },
        });
        (0, response_1.ok)(res, floors);
    }
    catch (e) {
        next(e);
    }
});
router.post('/properties/:propertyId/floors', (0, validate_1.validate)(createFloorSchema), async (req, res, next) => {
    try {
        const propertyId = req.params.propertyId;
        await checkPropertyAccess(req, propertyId);
        let floorNumber = req.body.floorNumber;
        if (floorNumber === undefined) {
            const last = await db_1.prisma.floor.findFirst({ where: { propertyId }, orderBy: { floorNumber: 'desc' } });
            floorNumber = last ? last.floorNumber + 1 : 0;
        }
        const floor = await db_1.prisma.floor.create({
            data: { name: req.body.name, floorNumber, description: req.body.description, status: req.body.status, propertyId },
        });
        (0, response_1.created)(res, floor, 'Floor created');
    }
    catch (e) {
        next(e);
    }
});
router.get('/floors/:id', async (req, res, next) => {
    try {
        const floor = await db_1.prisma.floor.findUnique({
            where: { id: req.params.id },
            include: { flats: { include: { rooms: { include: { beds: true } }, beds: true } }, rooms: { include: { beds: true } } },
        });
        if (!floor)
            throw new errors_1.NotFoundError();
        const prop = await db_1.prisma.property.findUnique({ where: { id: floor.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        (0, response_1.ok)(res, floor);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/floors/:id', async (req, res, next) => {
    try {
        const floor = await db_1.prisma.floor.findUnique({ where: { id: req.params.id } });
        if (!floor)
            throw new errors_1.NotFoundError();
        const prop = await db_1.prisma.property.findUnique({ where: { id: floor.propertyId } });
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop?.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const updated = await db_1.prisma.floor.update({ where: { id: req.params.id }, data: req.body });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.delete('/floors/:id', async (req, res, next) => {
    try {
        const floorId = req.params.id;
        await checkFloorAccess(req, floorId);
        const busy = await db_1.prisma.bed.count({
            where: { floorId, bedStatus: { in: ['occupied', 'reserved'] } },
        });
        if (busy > 0)
            throw new errors_1.ConflictError('This floor has occupied or reserved beds. Move those tenants first.');
        await db_1.prisma.floor.delete({ where: { id: floorId } });
        (0, response_1.ok)(res, null, 'Floor deleted');
    }
    catch (e) {
        next(e);
    }
});
// Flats
router.get('/floors/:floorId/flats', async (req, res, next) => {
    try {
        const floorId = req.params.floorId;
        await checkFloorAccess(req, floorId);
        const flats = await db_1.prisma.flat.findMany({
            where: { floorId },
            include: { rooms: { include: { beds: true } }, beds: true },
            orderBy: { createdAt: 'asc' },
        });
        (0, response_1.ok)(res, flats);
    }
    catch (e) {
        next(e);
    }
});
router.post('/floors/:floorId/flats', (0, validate_1.validate)(createFlatSchema), async (req, res, next) => {
    try {
        const floorId = req.params.floorId;
        const floor = await checkFloorAccess(req, floorId);
        const sharing = req.body.sharingCapacity || 0;
        const rent = req.body.monthlyRentPerBed || 0;
        const flat = await db_1.prisma.$transaction(async (tx) => {
            const createdFlat = await tx.flat.create({
                data: { floorId, name: req.body.name, number: req.body.number, description: req.body.description, status: req.body.status },
            });
            if (sharing > 0) {
                const base = (req.body.number || req.body.name).trim().replace(/\s+/g, '-');
                for (let i = 0; i < sharing; i++) {
                    await tx.bed.create({
                        data: {
                            propertyId: floor.propertyId,
                            floorId,
                            flatId: createdFlat.id,
                            roomId: null,
                            bedNumber: `${base}-${i + 1}`,
                            monthlyRent: rent,
                            bedStatus: 'available',
                        },
                    });
                }
            }
            return tx.flat.findUnique({ where: { id: createdFlat.id }, include: { rooms: true, beds: true } });
        });
        (0, response_1.created)(res, flat, sharing > 0 ? `Flat created with ${sharing} beds` : 'Flat created');
    }
    catch (e) {
        next(e);
    }
});
router.patch('/flats/:id', async (req, res, next) => {
    try {
        await checkFlatAccess(req, req.params.id);
        const updated = await db_1.prisma.flat.update({ where: { id: req.params.id }, data: req.body });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.delete('/flats/:id', async (req, res, next) => {
    try {
        const flatId = req.params.id;
        const { flat } = await checkFlatAccess(req, flatId);
        const busy = await db_1.prisma.bed.count({
            where: { OR: [{ room: { flatId: flat.id } }, { flatId: flat.id }], bedStatus: { in: ['occupied', 'reserved'] } },
        });
        if (busy > 0)
            throw new errors_1.ConflictError('This flat has occupied or reserved beds. Move those tenants first.');
        await db_1.prisma.flat.delete({ where: { id: flatId } });
        (0, response_1.ok)(res, null, 'Flat deleted');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
