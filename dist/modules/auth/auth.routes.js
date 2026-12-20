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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const db_1 = require("../../config/db");
const wa = __importStar(require("../whatsapp/whatsapp.service"));
const env_1 = require("../../config/env");
const auth_1 = require("../../middleware/auth");
const validate_1 = require("../../middleware/validate");
const response_1 = require("../../utils/response");
const errors_1 = require("../../utils/errors");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const registerSchema = zod_1.z.object({
    fullName: zod_1.z.string().min(2),
    mobileNumber: zod_1.z.string().min(8),
    email: zod_1.z.string().email(),
    password: zod_1.z.string().min(6),
    businessName: zod_1.z.string().min(2),
});
// Owners can sign in with User ID (email, username, or mobile number) + password.
async function findUserByIdentifier(identifier) {
    const raw = String(identifier || '').trim();
    if (!raw)
        return null;
    const or = [{ email: raw }, { username: raw }, { username: raw.toLowerCase() }];
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 10)
        or.push({ mobileNumber: digits.slice(-10) });
    return db_1.prisma.user.findFirst({ where: { OR: or } });
}
const loginSchema = zod_1.z.object({
    email: zod_1.z.string().min(1),
    password: zod_1.z.string().min(1),
});
function issueTokens(user) {
    const accessToken = jsonwebtoken_1.default.sign({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId }, env_1.env.accessSecret, { expiresIn: '15m' });
    const refreshToken = jsonwebtoken_1.default.sign({ id: user.id, type: 'refresh', jti: (0, uuid_1.v4)() }, env_1.env.refreshSecret, { expiresIn: '30d' });
    return { accessToken, refreshToken };
}
router.post('/register', (0, validate_1.validate)(registerSchema), async (req, res, next) => {
    try {
        const { fullName, mobileNumber, email, password, businessName } = req.body;
        const exists = await db_1.prisma.user.findUnique({ where: { email } });
        if (exists)
            throw new errors_1.ConflictError('Email already registered');
        const passwordHash = await bcryptjs_1.default.hash(password, 10);
        // create tenant workspace
        const tenant = await db_1.prisma.tenant.create({
            data: { name: businessName, slug: businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now() },
        });
        const user = await db_1.prisma.user.create({
            data: { email, passwordHash, role: 'PG_OWNER', tenantId: tenant.id },
        });
        // default subscription: trial 14 days on Starter-like plan (find or create)
        let plan = await db_1.prisma.subscriptionPlan.findFirst({ where: { name: 'Starter' } });
        if (!plan) {
            plan = await db_1.prisma.subscriptionPlan.create({
                data: { name: 'Starter', description: 'Starter plan', price: 0, durationDays: 30, trialDays: 14, propertyLimit: 1, bedLimit: 50, featureAccess: { basicReports: true } },
            });
        }
        await db_1.prisma.subscription.create({
            data: { tenantId: tenant.id, planId: plan.id, status: 'active', startedAt: new Date(), expiresAt: new Date(Date.now() + 14 * 86400000) },
        });
        const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
        await db_1.prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
        (0, response_1.created)(res, { user: { id: user.id, email: user.email, role: user.role, tenantId: user.tenantId }, ...tokens }, 'Registered');
    }
    catch (e) {
        next(e);
    }
});
router.post('/login', (0, validate_1.validate)(loginSchema), async (req, res, next) => {
    try {
        const { email, password } = req.body;
        const user = await findUserByIdentifier(email);
        if (!user)
            throw new errors_1.UnauthorizedError('Invalid User ID or password');
        const passwordOk = await bcryptjs_1.default.compare(password, user.passwordHash);
        if (!passwordOk)
            throw new errors_1.UnauthorizedError('Invalid User ID or password');
        if (user.role === 'PG_OWNER' && user.tenantId) {
            const tenant = await db_1.prisma.tenant.findUnique({ where: { id: user.tenantId } });
            if (tenant && !tenant.isActive)
                throw new errors_1.UnauthorizedError('This account is suspended. Contact the administrator.');
        }
        const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
        await db_1.prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
        (0, response_1.ok)(res, { user: { id: user.id, email: user.email, username: user.username, mobileNumber: user.mobileNumber, role: user.role, tenantId: user.tenantId }, ...tokens }, 'Logged in');
    }
    catch (e) {
        next(e);
    }
});
router.post('/refresh', async (req, res, next) => {
    try {
        const { refreshToken } = req.body;
        if (!refreshToken)
            throw new errors_1.UnauthorizedError();
        const stored = await db_1.prisma.refreshToken.findUnique({ where: { token: refreshToken } });
        if (!stored || stored.revokedAt || stored.expiresAt < new Date())
            throw new errors_1.UnauthorizedError('Invalid refresh token');
        const payload = jsonwebtoken_1.default.verify(refreshToken, env_1.env.refreshSecret);
        const user = await db_1.prisma.user.findUnique({ where: { id: payload.id } });
        if (!user)
            throw new errors_1.UnauthorizedError();
        const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
        // rotate
        await db_1.prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
        await db_1.prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
        (0, response_1.ok)(res, tokens);
    }
    catch (e) {
        next(e);
    }
});
router.post('/logout', auth_1.authenticate, async (req, res, next) => {
    try {
        const { refreshToken } = req.body;
        if (refreshToken)
            await db_1.prisma.refreshToken.updateMany({ where: { token: refreshToken }, data: { revokedAt: new Date() } });
        (0, response_1.ok)(res, null, 'Logged out');
    }
    catch (e) {
        next(e);
    }
});
router.get('/me', auth_1.authenticate, async (req, res, next) => {
    try {
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id }, include: { tenant: true } });
        if (!user)
            throw new errors_1.UnauthorizedError();
        const { passwordHash: _p, ...safe } = user;
        (0, response_1.ok)(res, safe);
    }
    catch (e) {
        next(e);
    }
});
const updateMeSchema = zod_1.z.object({
    mobileNumber: zod_1.z.string().optional(),
    ownerName: zod_1.z.string().optional(),
    businessName: zod_1.z.string().optional(),
    address: zod_1.z.string().optional(),
    city: zod_1.z.string().optional(),
    state: zod_1.z.string().optional(),
    pinCode: zod_1.z.string().optional(),
});
router.patch('/me', auth_1.authenticate, (0, validate_1.validate)(updateMeSchema), async (req, res, next) => {
    try {
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user)
            throw new errors_1.UnauthorizedError();
        const { mobileNumber, ownerName, businessName, address, city, state, pinCode } = req.body;
        const mobile = mobileNumber ? String(mobileNumber).replace(/\D/g, '').slice(-10) : undefined;
        if (mobile) {
            const clash = await db_1.prisma.user.findFirst({ where: { mobileNumber: mobile, NOT: { id: user.id } } });
            if (clash)
                throw new errors_1.ConflictError('Mobile number is already in use');
            await db_1.prisma.user.update({ where: { id: user.id }, data: { mobileNumber: mobile } });
        }
        if (user.tenantId) {
            const tenantData = {};
            if (ownerName !== undefined)
                tenantData.ownerName = ownerName;
            if (businessName !== undefined)
                tenantData.name = businessName;
            if (address !== undefined)
                tenantData.address = address;
            if (city !== undefined)
                tenantData.city = city;
            if (state !== undefined)
                tenantData.state = state;
            if (pinCode !== undefined)
                tenantData.pinCode = pinCode;
            if (mobile)
                tenantData.mobileNumber = mobile;
            if (Object.keys(tenantData).length)
                await db_1.prisma.tenant.update({ where: { id: user.tenantId }, data: tenantData });
        }
        const fresh = await db_1.prisma.user.findUnique({ where: { id: user.id }, include: { tenant: true } });
        const { passwordHash: _p, ...safe } = fresh;
        (0, response_1.ok)(res, safe, 'Profile updated');
    }
    catch (e) {
        next(e);
    }
});
const changePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(1, 'Current password is required'),
    newPassword: zod_1.z.string().min(6, 'New password must be at least 6 characters'),
});
// Owner changes their own password from the mobile Profile screen.
router.post('/change-password', auth_1.authenticate, (0, validate_1.validate)(changePasswordSchema), async (req, res, next) => {
    try {
        const { currentPassword, newPassword } = req.body;
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user)
            throw new errors_1.UnauthorizedError();
        const okNow = await bcryptjs_1.default.compare(currentPassword, user.passwordHash);
        if (!okNow)
            throw new errors_1.UnauthorizedError('Current password is wrong');
        await db_1.prisma.user.update({
            where: { id: user.id },
            data: { passwordHash: await bcryptjs_1.default.hash(newPassword, 10), passwordPlain: newPassword },
        });
        (0, response_1.ok)(res, null, 'Password changed');
    }
    catch (e) {
        next(e);
    }
});
// In-memory OTP store (dev). In production, use Redis + SMS provider.
const otpStore = new Map();
function normalizeMobile(input) {
    const digits = String(input).replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
}
router.post('/send-otp', async (req, res, next) => {
    try {
        const mobileNumber = normalizeMobile(req.body.mobileNumber);
        if (!mobileNumber)
            throw new errors_1.AppError('mobileNumber required', 400);
        const otp = String(Math.floor(100000 + Math.random() * 900000));
        otpStore.set(mobileNumber, { otp, expires: Date.now() + 5 * 60 * 1000 });
        // Send via WhatsApp if connected
        const sent = await wa.sendWhatsAppMessage(mobileNumber, `Your PG Pro OTP is ${otp}. Valid for 5 minutes.`);
        (0, response_1.ok)(res, { mobileNumber, otp: sent ? undefined : otp, sentViaWhatsApp: sent, expiresIn: 300 }, 'OTP sent');
    }
    catch (e) {
        next(e);
    }
});
router.post('/verify-otp', async (req, res, next) => {
    try {
        const mobileNumber = normalizeMobile(req.body.mobileNumber);
        const otp = req.body.otp;
        const rec = otpStore.get(mobileNumber);
        if (!rec || rec.expires < Date.now())
            throw new errors_1.UnauthorizedError('OTP expired or not found');
        if (rec.otp !== otp)
            throw new errors_1.UnauthorizedError('Invalid OTP');
        otpStore.delete(mobileNumber);
        const user = await db_1.prisma.user.findUnique({ where: { mobileNumber } });
        if (!user)
            throw new errors_1.AppError('No admin account for this number', 404);
        const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
        await db_1.prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
        (0, response_1.ok)(res, { user: { id: user.id, email: user.email, username: user.username, role: user.role, tenantId: user.tenantId, mobileNumber: user.mobileNumber }, ...tokens }, 'Verified');
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
