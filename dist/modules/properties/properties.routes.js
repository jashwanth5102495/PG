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
router.use((0, auth_1.requireRole)('SUPER_ADMIN', 'PG_OWNER', 'STAFF'));
const createSchema = zod_1.z.object({
    name: zod_1.z.string().min(2),
    code: zod_1.z.string().min(2),
    address: zod_1.z.string().min(2),
    city: zod_1.z.string().min(1),
    state: zod_1.z.string().optional(),
    pinCode: zod_1.z.string().optional(),
    contactNumber: zod_1.z.string().optional(),
    propertyManager: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
    status: zod_1.z.string().default('active'),
    tenantId: zod_1.z.string().optional(),
});
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.tenantId = tid;
        const properties = await db_1.prisma.property.findMany({ where, orderBy: { createdAt: 'desc' } });
        (0, response_1.ok)(res, properties);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req) || req.body.tenantId;
        if (!tid)
            throw new errors_1.ForbiddenError('tenantId required');
        const { tenantId: _t, ...data } = req.body;
        const prop = await db_1.prisma.property.create({ data: { ...data, tenantId: tid } });
        (0, response_1.created)(res, prop);
    }
    catch (e) {
        next(e);
    }
});
router.get('/:id', async (req, res, next) => {
    try {
        const prop = await db_1.prisma.property.findUnique({ where: { id: req.params.id } });
        if (!prop)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        (0, response_1.ok)(res, prop);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/:id', async (req, res, next) => {
    try {
        const prop = await db_1.prisma.property.findUnique({ where: { id: req.params.id } });
        if (!prop)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        const updated = await db_1.prisma.property.update({ where: { id: req.params.id }, data: req.body });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.delete('/:id', async (req, res, next) => {
    try {
        const prop = await db_1.prisma.property.findUnique({ where: { id: req.params.id }, include: { beds: true } });
        if (!prop)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && prop.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        // soft: archive instead of delete if occupied
        const occupied = prop.beds.some((b) => b.bedStatus === 'occupied');
        if (occupied) {
            await db_1.prisma.property.update({ where: { id: req.params.id }, data: { status: 'archived' } });
            (0, response_1.ok)(res, null, 'Property archived (occupied inventory preserved)');
        }
        else {
            await db_1.prisma.property.delete({ where: { id: req.params.id } });
            (0, response_1.ok)(res, null, 'Deleted');
        }
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
