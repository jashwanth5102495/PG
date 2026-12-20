"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const response_1 = require("../../utils/response");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = tid ? { tenantId: tid } : {};
        const list = await db_1.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 });
        (0, response_1.ok)(res, list);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const n = await db_1.prisma.notification.create({ data: { ...req.body, tenantId: tid } });
        (0, response_1.ok)(res, n);
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
