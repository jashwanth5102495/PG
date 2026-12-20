"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const response_1 = require("../../utils/response");
const errors_1 = require("../../utils/errors");
const fees_1 = require("../../utils/fees");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
router.get('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const where = tid ? { tenantProfile: { tenantId: tid } } : {};
        if (req.query.propertyId)
            where.tenantProfile = { ...where.tenantProfile, /* property via bed */ };
        const list = await db_1.prisma.payment.findMany({ where, include: { tenantProfile: true }, orderBy: { paymentDate: 'desc' } });
        (0, response_1.ok)(res, list);
    }
    catch (e) {
        next(e);
    }
});
// Fee collection summary: total fee, collected and pending per tenant
router.get('/fee-summary', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const summary = await (0, fees_1.getFeeSummary)(tid);
        (0, response_1.ok)(res, summary);
    }
    catch (e) {
        next(e);
    }
});
router.get('/:id', async (req, res, next) => {
    try {
        const p = await db_1.prisma.payment.findUnique({ where: { id: req.params.id }, include: { tenantProfile: true, allocations: true } });
        if (!p)
            throw new errors_1.NotFoundError();
        const tid = (0, auth_1.resolveTenantId)(req);
        if (tid && p.tenantProfile.tenantId !== tid)
            throw new errors_1.ForbiddenError();
        (0, response_1.ok)(res, p);
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
