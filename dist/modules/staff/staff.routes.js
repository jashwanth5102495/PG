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
    userId: zod_1.z.string(),
    propertyId: zod_1.z.string().optional(),
    role: zod_1.z.string(),
    permissions: zod_1.z.array(zod_1.z.string()).default([]),
});
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.user = { tenantId: tid };
        const list = await db_1.prisma.staffAssignment.findMany({ where, include: { user: true } });
        (0, response_1.ok)(res, list);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const sa = await db_1.prisma.staffAssignment.create({ data: { ...req.body, permissions: req.body.permissions } });
        (0, response_1.created)(res, sa);
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
