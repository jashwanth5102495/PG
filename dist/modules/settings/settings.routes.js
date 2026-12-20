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
        const list = await db_1.prisma.ownerSettings.findMany({ where: tid ? { tenantId: tid } : {} });
        (0, response_1.ok)(res, list);
    }
    catch (e) {
        next(e);
    }
});
router.post('/', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        if (!tid)
            return res.status(400).json({ success: false, message: 'tenantId required' });
        const s = await db_1.prisma.ownerSettings.upsert({
            where: { tenantId_key: { tenantId: tid, key: req.body.key } },
            update: { value: req.body.value },
            create: { tenantId: tid, key: req.body.key, value: req.body.value },
        });
        (0, response_1.ok)(res, s);
    }
    catch (e) {
        next(e);
    }
});
function parsePrices(v) {
    try {
        const p = JSON.parse(v || '{}');
        return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
    }
    catch {
        return {};
    }
}
// Sharing-wise price per bed set by the owner (1 to 10 sharing)
router.get('/sharing-prices', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        if (!tid)
            return (0, response_1.ok)(res, {});
        const row = await db_1.prisma.ownerSettings.findUnique({
            where: { tenantId_key: { tenantId: tid, key: 'sharing_prices' } },
        });
        (0, response_1.ok)(res, parsePrices(row?.value));
    }
    catch (e) {
        next(e);
    }
});
router.post('/sharing-prices', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        if (!tid)
            return res.status(400).json({ success: false, message: 'tenantId required' });
        const prices = req.body?.prices;
        if (!prices || typeof prices !== 'object' || Array.isArray(prices)) {
            return res.status(400).json({ success: false, message: 'prices required' });
        }
        const clean = {};
        for (const [k, v] of Object.entries(prices)) {
            const n = Number(k);
            const p = Number(v);
            if (!Number.isInteger(n) || n < 1 || n > 10) {
                return res.status(400).json({ success: false, message: 'Sharing must be between 1 and 10' });
            }
            if (isNaN(p) || p < 0) {
                return res.status(400).json({ success: false, message: 'Price must be 0 or more' });
            }
            clean[String(n)] = p;
        }
        await db_1.prisma.ownerSettings.upsert({
            where: { tenantId_key: { tenantId: tid, key: 'sharing_prices' } },
            update: { value: JSON.stringify(clean) },
            create: { tenantId: tid, key: 'sharing_prices', value: JSON.stringify(clean) },
        });
        (0, response_1.ok)(res, clean, 'Prices saved');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
