"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const response_1 = require("../../utils/response");
const errors_1 = require("../../utils/errors");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate, (0, auth_1.requireRole)('SUPER_ADMIN'));
// Dashboard
router.get('/dashboard', async (req, res, next) => {
    try {
        // Optional "as on date" filter (YYYY-MM-DD). Counts data created up to that day.
        const dateStr = String(req.query.date || '');
        let asOf = null;
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
            const parsed = new Date(`${dateStr}T23:59:59.999Z`);
            if (!isNaN(parsed.getTime()))
                asOf = parsed;
        }
        const createdWhere = asOf ? { createdAt: { lte: asOf } } : {};
        const payWhere = asOf ? { paymentDate: { lte: asOf } } : {};
        const [owners, properties, beds, occupied, subs, revenue, props, bedRows, payments] = await Promise.all([
            db_1.prisma.tenant.count({ where: createdWhere }),
            db_1.prisma.property.count({ where: createdWhere }),
            db_1.prisma.bed.count({ where: createdWhere }),
            db_1.prisma.bed.count({ where: { ...createdWhere, bedStatus: 'occupied' } }),
            db_1.prisma.subscription.count({ where: { status: 'active' } }),
            db_1.prisma.subscriptionPayment.aggregate({ _sum: { amount: true }, where: payWhere }),
            db_1.prisma.property.findMany({
                where: createdWhere,
                orderBy: { createdAt: 'asc' },
                include: { tenant: { select: { id: true, name: true, ownerName: true, totalBeds: true, isActive: true } } },
            }),
            db_1.prisma.bed.findMany({ where: createdWhere, select: { propertyId: true, bedStatus: true } }),
            db_1.prisma.subscriptionPayment.findMany({
                where: payWhere,
                orderBy: { paymentDate: 'desc' },
                take: 10,
                include: { subscription: { include: { tenant: { select: { name: true, ownerName: true } }, plan: true } } },
            }),
        ]);
        const bedCounts = new Map();
        for (const b of bedRows) {
            const m = bedCounts.get(b.propertyId) || {};
            m[b.bedStatus] = (m[b.bedStatus] || 0) + 1;
            bedCounts.set(b.propertyId, m);
        }
        const propertyStats = props.map((p) => {
            const counts = bedCounts.get(p.id) || {};
            const total = Object.values(counts).reduce((a, b) => a + b, 0);
            return {
                id: p.id,
                name: p.name,
                code: p.code,
                city: p.city,
                status: p.tenant?.isActive === false ? 'suspended' : p.status,
                ownerId: p.tenantId,
                ownerName: p.tenant?.ownerName || p.tenant?.name || '',
                pgName: p.tenant?.name || p.name,
                ownerIsActive: p.tenant?.isActive ?? true,
                ownerReportedBeds: p.tenant?.totalBeds ?? 0,
                totalBeds: total,
                occupiedBeds: counts.occupied || 0,
                availableBeds: counts.available || 0,
                reservedBeds: counts.reserved || 0,
                maintenanceBeds: (counts.maintenance || 0) + (counts.inactive || 0),
            };
        });
        (0, response_1.ok)(res, {
            totalOwners: owners,
            totalProperties: properties,
            totalBeds: beds,
            occupiedBeds: occupied,
            vacantBeds: beds - occupied,
            occupancyPct: beds ? Math.round((occupied / beds) * 100) : 0,
            activeSubscriptions: subs,
            totalSubscriptionRevenue: revenue._sum.amount || 0,
            asOf: asOf ? asOf.toISOString() : null,
            properties: propertyStats,
            recentPayments: payments.map((p) => ({
                id: p.id,
                amount: Number(p.amount),
                paymentDate: p.paymentDate,
                paymentMethod: p.paymentMethod,
                tenantName: p.subscription?.tenant?.name || '',
                ownerName: p.subscription?.tenant?.ownerName || '',
                planName: p.subscription?.plan?.name || '',
            })),
        });
    }
    catch (e) {
        next(e);
    }
});
// Owners (tenants)
const ownerSelect = { id: true, email: true, username: true, mobileNumber: true, passwordPlain: true, role: true, isEmailVerified: true, createdAt: true };
router.get('/owners', async (req, res, next) => {
    try {
        const tenants = await db_1.prisma.tenant.findMany({
            orderBy: { createdAt: 'desc' },
            include: {
                users: { select: ownerSelect },
                properties: { select: { id: true, name: true, code: true, address: true, city: true, status: true } },
                subscriptions: { include: { plan: true }, orderBy: { createdAt: 'desc' }, take: 1 },
            },
        });
        (0, response_1.ok)(res, tenants);
    }
    catch (e) {
        next(e);
    }
});
const ownerSchema = zod_1.z.object({
    ownerName: zod_1.z.string().trim().min(2, 'Owner name is required'),
    pgName: zod_1.z.string().trim().min(2, 'PG name is required'),
    mobileNumber: zod_1.z.string().trim().min(10, 'Valid mobile number is required'),
    alternateMobile: zod_1.z.string().trim().optional().or(zod_1.z.literal('')),
    userId: zod_1.z.string().trim().min(3, 'User ID must be at least 3 characters').regex(/^[a-zA-Z0-9._-]+$/, 'User ID can use letters, numbers, dot, dash, underscore'),
    password: zod_1.z.string().min(6, 'Password must be at least 6 characters'),
    email: zod_1.z.string().trim().email('Invalid email').optional().or(zod_1.z.literal('')),
    address: zod_1.z.string().trim().min(3, 'Address is required'),
    city: zod_1.z.string().trim().optional().or(zod_1.z.literal('')),
    state: zod_1.z.string().trim().optional().or(zod_1.z.literal('')),
    pinCode: zod_1.z.string().trim().optional().or(zod_1.z.literal('')),
    totalFloors: zod_1.z.coerce.number().int().min(0).optional(),
    totalFlats: zod_1.z.coerce.number().int().min(0).optional(),
    totalBeds: zod_1.z.coerce.number().int().min(0).optional(),
    monthlyRent: zod_1.z.coerce.number().min(0).optional(),
    notes: zod_1.z.string().trim().optional().or(zod_1.z.literal('')),
});
function normMobile(v) {
    const d = String(v || '').replace(/\D/g, '');
    return d.length > 10 ? d.slice(-10) : d;
}
function slugify(v) {
    return v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'pg';
}
router.post('/owners', async (req, res, next) => {
    try {
        const parsed = ownerSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid input', code: 'VALIDATION_ERROR' });
        }
        const b = parsed.data;
        const bcrypt = (await Promise.resolve().then(() => __importStar(require('bcryptjs')))).default;
        const username = b.userId.toLowerCase();
        const mobile = normMobile(b.mobileNumber);
        const altMobile = b.alternateMobile ? normMobile(b.alternateMobile) : '';
        const email = b.email ? b.email.toLowerCase() : `${username}@pgowners.local`;
        const dupUser = await db_1.prisma.user.findFirst({ where: { OR: [{ email }, { username }, { mobileNumber: mobile }] } });
        if (dupUser) {
            const field = dupUser.email === email ? 'Email' : dupUser.username === username ? 'User ID' : 'Mobile number';
            return res.status(409).json({ success: false, message: `${field} is already in use`, code: 'CONFLICT' });
        }
        const dupTenant = await db_1.prisma.tenant.findFirst({ where: { mobileNumber: mobile } });
        if (dupTenant)
            return res.status(409).json({ success: false, message: 'An owner with this mobile number already exists', code: 'CONFLICT' });
        const passwordHash = await bcrypt.hash(b.password, 10);
        const tenant = await db_1.prisma.tenant.create({
            data: {
                name: b.pgName,
                slug: `${slugify(b.pgName)}-${Date.now().toString(36)}`,
                ownerName: b.ownerName,
                mobileNumber: mobile,
                alternateMobile: altMobile || null,
                address: b.address,
                city: b.city || null,
                state: b.state || null,
                pinCode: b.pinCode || null,
                totalFloors: b.totalFloors ?? null,
                totalFlats: b.totalFlats ?? null,
                totalBeds: b.totalBeds ?? null,
                description: b.notes || null,
            },
        });
        const user = await db_1.prisma.user.create({
            data: { email, username, mobileNumber: mobile, passwordHash, passwordPlain: b.password, role: 'PG_OWNER', tenantId: tenant.id },
        });
        // Primary property for the owner workspace
        const property = await db_1.prisma.property.create({
            data: {
                tenantId: tenant.id,
                name: b.pgName,
                code: 'PG' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10),
                address: b.address,
                city: b.city || 'NA',
                state: b.state || null,
                pinCode: b.pinCode || null,
                contactNumber: mobile,
                propertyManager: b.ownerName,
                description: b.notes || null,
                status: 'active',
            },
        });
        // Default subscription
        let plan = await db_1.prisma.subscriptionPlan.findFirst({ where: { name: 'Starter' } });
        if (!plan) {
            plan = await db_1.prisma.subscriptionPlan.create({
                data: { name: 'Starter', description: 'Starter plan', price: 0, durationDays: 30, trialDays: 14, propertyLimit: 1, bedLimit: 50, featureAccess: { basicReports: true } },
            });
        }
        await db_1.prisma.subscription.create({
            data: { tenantId: tenant.id, planId: plan.id, status: 'active', startedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86400000) },
        });
        (0, response_1.created)(res, {
            tenant,
            property,
            user: { id: user.id, email: user.email, username: user.username, mobileNumber: user.mobileNumber, role: user.role, tenantId: user.tenantId },
        }, 'Owner created');
    }
    catch (e) {
        next(e);
    }
});
router.patch('/owners/:id', async (req, res, next) => {
    try {
        const id = req.params.id;
        const tenant = await db_1.prisma.tenant.findUnique({ where: { id } });
        if (!tenant)
            throw new errors_1.NotFoundError();
        const b = req.body || {};
        const data = {};
        for (const key of ['name', 'ownerName', 'address', 'city', 'state', 'pinCode', 'alternateMobile', 'description', 'isActive']) {
            if (b[key] !== undefined)
                data[key] = b[key];
        }
        if (b.mobileNumber !== undefined)
            data.mobileNumber = normMobile(b.mobileNumber);
        for (const key of ['totalFloors', 'totalFlats', 'totalBeds']) {
            if (b[key] !== undefined)
                data[key] = b[key] === '' || b[key] === null ? null : Number(b[key]);
        }
        const updated = await db_1.prisma.tenant.update({ where: { id }, data });
        // Keep the owner login user in sync
        const user = await db_1.prisma.user.findFirst({ where: { tenantId: id, role: 'PG_OWNER' } });
        if (user) {
            const userData = {};
            if (b.mobileNumber !== undefined)
                userData.mobileNumber = normMobile(b.mobileNumber);
            if (b.password) {
                userData.passwordHash = await (await Promise.resolve().then(() => __importStar(require('bcryptjs')))).default.hash(String(b.password), 10);
                userData.passwordPlain = String(b.password);
            }
            if (b.userId && b.userId !== user.username)
                userData.username = String(b.userId).toLowerCase();
            if (Object.keys(userData).length)
                await db_1.prisma.user.update({ where: { id: user.id }, data: userData });
        }
        // Mirror basic details on the primary property
        if (b.name !== undefined || b.address !== undefined || b.mobileNumber !== undefined) {
            await db_1.prisma.property.updateMany({
                where: { tenantId: id },
                data: {
                    ...(b.name !== undefined ? { name: b.name } : {}),
                    ...(b.address !== undefined ? { address: b.address } : {}),
                    ...(b.mobileNumber !== undefined ? { contactNumber: normMobile(b.mobileNumber) } : {}),
                },
            });
        }
        (0, response_1.ok)(res, updated, 'Owner updated');
    }
    catch (e) {
        next(e);
    }
});
router.patch('/owners/:id/status', async (req, res, next) => {
    try {
        const id = req.params.id;
        const tenant = await db_1.prisma.tenant.findUnique({ where: { id } });
        if (!tenant)
            throw new errors_1.NotFoundError();
        const isActive = Boolean(req.body.isActive);
        const updated = await db_1.prisma.tenant.update({ where: { id }, data: { isActive } });
        // Keep property status in sync with owner suspension.
        if (isActive) {
            await db_1.prisma.property.updateMany({ where: { tenantId: id, status: 'suspended' }, data: { status: 'active' } });
        }
        else {
            await db_1.prisma.property.updateMany({ where: { tenantId: id, status: 'active' }, data: { status: 'suspended' } });
        }
        (0, response_1.ok)(res, updated);
    }
    catch (e) {
        next(e);
    }
});
router.delete('/owners/:id', async (req, res, next) => {
    try {
        const id = req.params.id;
        const tenant = await db_1.prisma.tenant.findUnique({ where: { id } });
        if (!tenant)
            throw new errors_1.NotFoundError();
        await db_1.prisma.$transaction([
            db_1.prisma.user.deleteMany({ where: { tenantId: id } }),
            db_1.prisma.tenant.delete({ where: { id } }),
        ]);
        (0, response_1.ok)(res, null, 'Owner deleted');
    }
    catch (e) {
        next(e);
    }
});
// Properties (all)
router.get('/properties', async (req, res, next) => {
    try {
        const props = await db_1.prisma.property.findMany({ include: { tenant: true } });
        // Reflect owner suspension in property status so suspended PGs are not shown as active.
        const out = props.map((p) => ({
            ...p,
            status: p.tenant?.isActive === false ? 'suspended' : p.status,
        }));
        (0, response_1.ok)(res, out);
    }
    catch (e) {
        next(e);
    }
});
// Plans
router.get('/plans', async (req, res, next) => {
    try {
        (0, response_1.ok)(res, await db_1.prisma.subscriptionPlan.findMany());
    }
    catch (e) {
        next(e);
    }
});
router.post('/plans', async (req, res, next) => {
    try {
        (0, response_1.created)(res, await db_1.prisma.subscriptionPlan.create({ data: req.body }));
    }
    catch (e) {
        next(e);
    }
});
router.patch('/plans/:id', async (req, res, next) => {
    try {
        (0, response_1.ok)(res, await db_1.prisma.subscriptionPlan.update({ where: { id: req.params.id }, data: req.body }));
    }
    catch (e) {
        next(e);
    }
});
// Subscriptions
router.get('/subscriptions', async (req, res, next) => {
    try {
        (0, response_1.ok)(res, await db_1.prisma.subscription.findMany({ include: { tenant: true, plan: true } }));
    }
    catch (e) {
        next(e);
    }
});
// Support tickets
router.get('/support', async (req, res, next) => {
    try {
        (0, response_1.ok)(res, await db_1.prisma.supportTicket.findMany({ include: { comments: true } }));
    }
    catch (e) {
        next(e);
    }
});
router.post('/support', async (req, res, next) => {
    try {
        (0, response_1.created)(res, await db_1.prisma.supportTicket.create({ data: req.body }));
    }
    catch (e) {
        next(e);
    }
});
router.patch('/support/:id', async (req, res, next) => {
    try {
        (0, response_1.ok)(res, await db_1.prisma.supportTicket.update({ where: { id: req.params.id }, data: req.body }));
    }
    catch (e) {
        next(e);
    }
});
// Global settings
router.get('/settings', async (req, res, next) => {
    try {
        (0, response_1.ok)(res, await db_1.prisma.platformSetting.findMany());
    }
    catch (e) {
        next(e);
    }
});
router.post('/settings', async (req, res, next) => {
    try {
        (0, response_1.created)(res, await db_1.prisma.platformSetting.create({ data: req.body }));
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
