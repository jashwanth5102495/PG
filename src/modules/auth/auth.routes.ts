import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../config/db';
import * as wa from '../whatsapp/whatsapp.service';
import { env } from '../../config/env';
import { authenticate, AuthRequest } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { AppError, ConflictError, UnauthorizedError } from '../../utils/errors';
import { v4 as uuid } from 'uuid';

const router = Router();

const registerSchema = z.object({
  fullName: z.string().min(2),
  mobileNumber: z.string().min(8),
  email: z.string().email(),
  password: z.string().min(6),
  businessName: z.string().min(2),
});

// Owners can sign in with User ID (email, username, or mobile number) + password.
async function findUserByIdentifier(identifier: string) {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  const or: any[] = [{ email: raw }, { username: raw }, { username: raw.toLowerCase() }];
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) or.push({ mobileNumber: digits.slice(-10) });
  return prisma.user.findFirst({ where: { OR: or } });
}

const loginSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
});

function issueTokens(user: { id: string; email: string; role: string; tenantId: string | null }) {
  const accessToken = jwt.sign(
    { id: user.id, email: user.email, role: user.role, tenantId: user.tenantId },
    env.accessSecret,
    { expiresIn: '15m' }
  );
  const refreshToken = jwt.sign(
    { id: user.id, type: 'refresh', jti: uuid() },
    env.refreshSecret,
    { expiresIn: '30d' }
  );
  return { accessToken, refreshToken };
}

router.post('/register', validate(registerSchema), async (req, res, next) => {
  try {
    const { fullName, mobileNumber, email, password, businessName } = req.body;
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictError('Email already registered');
    const passwordHash = await bcrypt.hash(password, 10);
    // create tenant workspace
    const tenant = await prisma.tenant.create({
      data: { name: businessName, slug: businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now() },
    });
    const user = await prisma.user.create({
      data: { email, passwordHash, role: 'PG_OWNER', tenantId: tenant.id },
    });
    // default subscription: trial 14 days on Starter-like plan (find or create)
    let plan = await prisma.subscriptionPlan.findFirst({ where: { name: 'Starter' } });
    if (!plan) {
      plan = await prisma.subscriptionPlan.create({
        data: { name: 'Starter', description: 'Starter plan', price: 0, durationDays: 30, trialDays: 14, propertyLimit: 1, bedLimit: 50, featureAccess: { basicReports: true } },
      });
    }
    await prisma.subscription.create({
      data: { tenantId: tenant.id, planId: plan.id, status: 'active', startedAt: new Date(), expiresAt: new Date(Date.now() + 14 * 86400000) },
    });
    const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
    await prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
    created(res, { user: { id: user.id, email: user.email, role: user.role, tenantId: user.tenantId }, ...tokens }, 'Registered');
  } catch (e) { next(e); }
});

router.post('/login', validate(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await findUserByIdentifier(email);
    if (!user) throw new UnauthorizedError('Invalid User ID or password');
    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) throw new UnauthorizedError('Invalid User ID or password');
    if (user.role === 'PG_OWNER' && user.tenantId) {
      const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId } });
      if (tenant && !tenant.isActive) throw new UnauthorizedError('This account is suspended. Contact the administrator.');
    }
    const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
    await prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
    ok(res, { user: { id: user.id, email: user.email, username: user.username, mobileNumber: user.mobileNumber, role: user.role, tenantId: user.tenantId }, ...tokens }, 'Logged in');
  } catch (e) { next(e); }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) throw new UnauthorizedError();
    const stored = await prisma.refreshToken.findUnique({ where: { token: refreshToken } });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) throw new UnauthorizedError('Invalid refresh token');
    const payload = jwt.verify(refreshToken, env.refreshSecret) as any;
    const user = await prisma.user.findUnique({ where: { id: payload.id } });
    if (!user) throw new UnauthorizedError();
    const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
    // rotate
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    await prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
    ok(res, tokens);
  } catch (e) { next(e); }
});

router.post('/logout', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) await prisma.refreshToken.updateMany({ where: { token: refreshToken }, data: { revokedAt: new Date() } });
    ok(res, null, 'Logged out');
  } catch (e) { next(e); }
});

router.get('/me', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { tenant: true } });
    if (!user) throw new UnauthorizedError();
    const { passwordHash: _p, ...safe } = user;
    ok(res, safe);
  } catch (e) { next(e); }
});

const updateMeSchema = z.object({
  mobileNumber: z.string().optional(),
  ownerName: z.string().optional(),
  businessName: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pinCode: z.string().optional(),
});

router.patch('/me', authenticate, validate(updateMeSchema), async (req: AuthRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new UnauthorizedError();
    const { mobileNumber, ownerName, businessName, address, city, state, pinCode } = req.body;
    const mobile = mobileNumber ? String(mobileNumber).replace(/\D/g, '').slice(-10) : undefined;
    if (mobile) {
      const clash = await prisma.user.findFirst({ where: { mobileNumber: mobile, NOT: { id: user.id } } });
      if (clash) throw new ConflictError('Mobile number is already in use');
      await prisma.user.update({ where: { id: user.id }, data: { mobileNumber: mobile } });
    }
    if (user.tenantId) {
      const tenantData: any = {};
      if (ownerName !== undefined) tenantData.ownerName = ownerName;
      if (businessName !== undefined) tenantData.name = businessName;
      if (address !== undefined) tenantData.address = address;
      if (city !== undefined) tenantData.city = city;
      if (state !== undefined) tenantData.state = state;
      if (pinCode !== undefined) tenantData.pinCode = pinCode;
      if (mobile) tenantData.mobileNumber = mobile;
      if (Object.keys(tenantData).length) await prisma.tenant.update({ where: { id: user.tenantId }, data: tenantData });
    }
    const fresh = await prisma.user.findUnique({ where: { id: user.id }, include: { tenant: true } });
    const { passwordHash: _p, ...safe } = fresh!;
    ok(res, safe, 'Profile updated');
  } catch (e) { next(e); }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

// Owner changes their own password from the mobile Profile screen.
router.post('/change-password', authenticate, validate(changePasswordSchema), async (req: AuthRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new UnauthorizedError();
    const okNow = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!okNow) throw new UnauthorizedError('Current password is wrong');
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(newPassword, 10), passwordPlain: newPassword },
    });
    ok(res, null, 'Password changed');
  } catch (e) { next(e); }
});

// In-memory OTP store (dev). In production, use Redis + SMS provider.
const otpStore = new Map<string, { otp: string; expires: number }>();

function normalizeMobile(input: string): string {
  const digits = String(input).replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

router.post('/send-otp', async (req, res, next) => {
  try {
    const mobileNumber = normalizeMobile(req.body.mobileNumber);
    if (!mobileNumber) throw new AppError('mobileNumber required', 400);
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    otpStore.set(mobileNumber, { otp, expires: Date.now() + 5 * 60 * 1000 });
    // Send via WhatsApp if connected
    const sent = await wa.sendWhatsAppMessage(mobileNumber, `Your PG Pro OTP is ${otp}. Valid for 5 minutes.`);
    ok(res, { mobileNumber, otp: sent ? undefined : otp, sentViaWhatsApp: sent, expiresIn: 300 }, 'OTP sent');
  } catch (e) { next(e); }
});

router.post('/verify-otp', async (req, res, next) => {
  try {
    const mobileNumber = normalizeMobile(req.body.mobileNumber);
    const otp = req.body.otp;
    const rec = otpStore.get(mobileNumber);
    if (!rec || rec.expires < Date.now()) throw new UnauthorizedError('OTP expired or not found');
    if (rec.otp !== otp) throw new UnauthorizedError('Invalid OTP');
    otpStore.delete(mobileNumber);
    const user = await prisma.user.findUnique({ where: { mobileNumber } });
    if (!user) throw new AppError('No admin account for this number', 404);
    const tokens = issueTokens({ id: user.id, email: user.email, role: user.role, tenantId: user.tenantId });
    await prisma.refreshToken.create({ data: { userId: user.id, token: tokens.refreshToken, expiresAt: new Date(Date.now() + 30 * 86400000) } });
    ok(res, { user: { id: user.id, email: user.email, username: user.username, role: user.role, tenantId: user.tenantId, mobileNumber: user.mobileNumber }, ...tokens }, 'Verified');
  } catch (e) { next(e); }
});

export default router;