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
    propertyId: zod_1.z.string().optional(),
    category: zod_1.z.string(),
    title: zod_1.z.string().min(1),
    amount: zod_1.z.number().min(0),
    date: zod_1.z.string(),
    paymentMethod: zod_1.z.string().optional(),
    vendor: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
});
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = {};
        if (tid)
            where.property = { tenantId: tid };
        if (req.query.propertyId)
            where.propertyId = req.query.propertyId;
        if (req.query.category)
            where.category = req.query.category;
        const expenses = await db_1.prisma.expense.findMany({ where, orderBy: { date: 'desc' } });
        (0, response_1.ok)(res, expenses);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', (0, validate_1.validate)(createSchema), async (req, res, next) => {
    try {
        const data = { ...req.body, date: new Date(req.body.date), recordedBy: req.user.id };
        const e = await db_1.prisma.expense.create({ data });
        (0, response_1.created)(res, e);
    }
    catch (e) {
        next(e);
    }
});
router.patch('/:id', async (req, res, next) => {
    try {
        const e = await db_1.prisma.expense.findUnique({ where: { id: req.params.id } });
        if (!e)
            throw new errors_1.NotFoundError();
        const updated = await db_1.prisma.expense.update({ where: { id: req.params.id }, data: req.body });
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.delete('/:id', async (req, res, next) => {
    try {
        await db_1.prisma.expense.delete({ where: { id: req.params.id } });
        (0, response_1.ok)(res, null, 'Deleted');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
