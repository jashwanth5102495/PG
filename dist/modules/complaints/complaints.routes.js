"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const validate_1 = require("../../middleware/validate");
const response_1 = require("../../utils/response");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
const createSchema = zod_1.z.object({
    propertyId: zod_1.z.string().optional(),
    floorId: zod_1.z.string().optional(),
    roomId: zod_1.z.string().optional(),
    tenantProfileId: zod_1.z.string().optional(),
    title: zod_1.z.string().min(1),
    description: zod_1.z.string().min(1),
    category: zod_1.z.string(),
    priority: zod_1.z.string().default('medium'),
});
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.property = { tenantId: tid };
        if (req.query.status)
            where.status = req.query.status;
        const list = await db_1.prisma.complaint.findMany({ where, orderBy: { createdAt: 'desc' } });
        (0, response_1.ok)(res, list);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const c = await db_1.prisma.complaint.create({ data: { ...req.body, createdBy: req.user.id, status: 'open' } });
        (0, response_1.created)(res, c);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/:id', async (req, res, next) => {
    try {
        const updated = await db_1.prisma.complaint.update({ where: { id: req.params.id }, data: req.body });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.post('/:id/comments', async (req, res, next) => {
    try {
        const cm = await db_1.prisma.complaintComment.create({ data: { complaintId: req.params.id, userId: req.user.id, comment: req.body.comment } });
        (0, response_1.created)(res, cm);
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
