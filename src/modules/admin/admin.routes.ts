import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError } from '../../utils/errors';

const router = Router();
router.use(authenticate, requireRole('SUPER_ADMIN'));

// Dashboard
router.get('/dashboard', async (req: AuthRequest, res, next) => {
  try {
    const [owners, properties, beds, occupied, subs] = await Promise.all([
      prisma.tenant.count(),
      prisma.property.count(),
      prisma.bed.count(),
      prisma.bed.count({ where: { bedStatus: 'occupied' } }),
      prisma.subscription.count({ where: { status: 'active' } }),
    ]);
    const revenue = await prisma.subscriptionPayment.aggregate({ _sum: { amount: true } });
    ok(res, {
      totalOwners: owners,
      totalProperties: properties,
      totalBeds: beds,
      occupiedBeds: occupied,
      vacantBeds: beds - occupied,
      occupancyPct: beds ? Math.round((occupied / beds) * 100) : 0,
      activeSubscriptions: subs,
      totalSubscriptionRevenue: revenue._sum.amount || 0,
    });
  } catch (e) { next(e); }
});

// Owners (tenants)
const ownerSelect = { id: true, email: true, username: true, mobileNumber: true, passwordPlain: true, role: true, isEmailVerified: true, createdAt: true };

router.get('/owners', async (req: AuthRequest, res, next) => {
  try {
    const tenants = await prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        users: { select: ownerSelect },
        properties: { select: { id: true, name: true, code: true, address: true, city: true, status: true } },
        subscriptions: { include: { plan: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    ok(res, tenants);
  } catch (e) { next(e); }
});

const ownerSchema = z.object({
  ownerName: z.string().trim().min(2, 'Owner name is required'),
  pgName: z.string().trim().min(2, 'PG name is required'),
  mobileNumber: z.string().trim().min(10, 'Valid mobile number is required'),
  alternateMobile: z.string().trim().optional().or(z.literal('')),
  userId: z.string().trim().min(3, 'User ID must be at least 3 characters').regex(/^[a-zA-Z0-9._-]+$/, 'User ID can use letters, numbers, dot, dash, underscore'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  address: z.string().trim().min(3, 'Address is required'),
  city: z.string().trim().optional().or(z.literal('')),
  state: z.string().trim().optional().or(z.literal('')),
  pinCode: z.string().trim().optional().or(z.literal('')),
  totalFloors: z.coerce.number().int().min(0).optional(),
  totalFlats: z.coerce.number().int().min(0).optional(),
  totalBeds: z.coerce.number().int().min(0).optional(),
  monthlyRent: z.coerce.number().min(0).optional(),
  notes: z.string().trim().optional().or(z.literal('')),
});

function normMobile(v: string) {
  const d = String(v || '').replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
}

function slugify(v: string) {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'pg';
}

router.post('/owners', async (req: AuthRequest, res, next) => {
  try {
    const parsed = ownerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid input', code: 'VALIDATION_ERROR' });
    }
    const b = parsed.data;
    const bcrypt = (await import('bcryptjs')).default;
    const username = b.userId.toLowerCase();
    const mobile = normMobile(b.mobileNumber);
    const altMobile = b.alternateMobile ? normMobile(b.alternateMobile) : '';
    const email = b.email ? b.email.toLowerCase() : `${username}@pgowners.local`;

    const dupUser = await prisma.user.findFirst({ where: { OR: [{ email }, { username }, { mobileNumber: mobile }] } });
    if (dupUser) {
      const field = dupUser.email === email ? 'Email' : dupUser.username === username ? 'User ID' : 'Mobile number';
      return res.status(409).json({ success: false, message: `${field} is already in use`, code: 'CONFLICT' });
    }
    const dupTenant = await prisma.tenant.findFirst({ where: { mobileNumber: mobile } });
    if (dupTenant) return res.status(409).json({ success: false, message: 'An owner with this mobile number already exists', code: 'CONFLICT' });

    const passwordHash = await bcrypt.hash(b.password, 10);
    const tenant = await prisma.tenant.create({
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
    const user = await prisma.user.create({
      data: { email, username, mobileNumber: mobile, passwordHash, passwordPlain: b.password, role: 'PG_OWNER', tenantId: tenant.id },
    });
    // Primary property for the owner workspace
    const property = await prisma.property.create({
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
    let plan = await prisma.subscriptionPlan.findFirst({ where: { name: 'Starter' } });
    if (!plan) {
      plan = await prisma.subscriptionPlan.create({
        data: { name: 'Starter', description: 'Starter plan', price: 0, durationDays: 30, trialDays: 14, propertyLimit: 1, bedLimit: 50, featureAccess: { basicReports: true } },
      });
    }
    await prisma.subscription.create({
      data: { tenantId: tenant.id, planId: plan.id, status: 'active', startedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86400000) },
    });

    created(res, {
      tenant,
      property,
      user: { id: user.id, email: user.email, username: user.username, mobileNumber: user.mobileNumber, role: user.role, tenantId: user.tenantId },
    }, 'Owner created');
  } catch (e) { next(e); }
});

router.patch('/owners/:id', async (req: AuthRequest, res, next) => {
  try {
    const id = req.params.id as string;
    const tenant = await prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundError();
    const b = req.body || {};
    const data: any = {};
    for (const key of ['name', 'ownerName', 'address', 'city', 'state', 'pinCode', 'alternateMobile', 'description', 'isActive']) {
      if (b[key] !== undefined) data[key] = b[key];
    }
    if (b.mobileNumber !== undefined) data.mobileNumber = normMobile(b.mobileNumber);
    for (const key of ['totalFloors', 'totalFlats', 'totalBeds']) {
      if (b[key] !== undefined) data[key] = b[key] === '' || b[key] === null ? null : Number(b[key]);
    }
    const updated = await prisma.tenant.update({ where: { id }, data });

    // Keep the owner login user in sync
    const user = await prisma.user.findFirst({ where: { tenantId: id, role: 'PG_OWNER' } });
    if (user) {
      const userData: any = {};
      if (b.mobileNumber !== undefined) userData.mobileNumber = normMobile(b.mobileNumber);
      if (b.password) {
        userData.passwordHash = await (await import('bcryptjs')).default.hash(String(b.password), 10);
        userData.passwordPlain = String(b.password);
      }
      if (b.userId && b.userId !== user.username) userData.username = String(b.userId).toLowerCase();
      if (Object.keys(userData).length) await prisma.user.update({ where: { id: user.id }, data: userData });
    }
    // Mirror basic details on the primary property
    if (b.name !== undefined || b.address !== undefined || b.mobileNumber !== undefined) {
      await prisma.property.updateMany({
        where: { tenantId: id },
        data: {
          ...(b.name !== undefined ? { name: b.name } : {}),
          ...(b.address !== undefined ? { address: b.address } : {}),
          ...(b.mobileNumber !== undefined ? { contactNumber: normMobile(b.mobileNumber) } : {}),
        },
      });
    }
    ok(res, updated, 'Owner updated');
  } catch (e) { next(e); }
});

router.patch('/owners/:id/status', async (req: AuthRequest, res, next) => {
  try {
    const tenant = await prisma.tenant.findUnique({ where: { id: req.params.id as string } });
    if (!tenant) throw new NotFoundError();
    const updated = await prisma.tenant.update({ where: { id: req.params.id as string }, data: { isActive: req.body.isActive } });
    ok(res, updated);
  } catch (e) { next(e); }
});

// Properties (all)
router.get('/properties', async (req: AuthRequest, res, next) => {
  try {
    const props = await prisma.property.findMany({ include: { tenant: true } });
    ok(res, props);
  } catch (e) { next(e); }
});

// Plans
router.get('/plans', async (req: AuthRequest, res, next) => {
  try { ok(res, await prisma.subscriptionPlan.findMany()); } catch (e) { next(e); }
});
router.post('/plans', async (req: AuthRequest, res, next) => {
  try { created(res, await prisma.subscriptionPlan.create({ data: req.body })); } catch (e) { next(e); }
});
router.patch('/plans/:id', async (req: AuthRequest, res, next) => {
  try { ok(res, await prisma.subscriptionPlan.update({ where: { id: req.params.id as string }, data: req.body })); } catch (e) { next(e); }
});

// Subscriptions
router.get('/subscriptions', async (req: AuthRequest, res, next) => {
  try { ok(res, await prisma.subscription.findMany({ include: { tenant: true, plan: true } })); } catch (e) { next(e); }
});

// Support tickets
router.get('/support', async (req: AuthRequest, res, next) => {
  try { ok(res, await prisma.supportTicket.findMany({ include: { comments: true } })); } catch (e) { next(e); }
});
router.post('/support', async (req: AuthRequest, res, next) => {
  try { created(res, await prisma.supportTicket.create({ data: req.body })); } catch (e) { next(e); }
});
router.patch('/support/:id', async (req: AuthRequest, res, next) => {
  try { ok(res, await prisma.supportTicket.update({ where: { id: req.params.id as string }, data: req.body })); } catch (e) { next(e); }
});

// Global settings
router.get('/settings', async (req: AuthRequest, res, next) => {
  try { ok(res, await prisma.platformSetting.findMany()); } catch (e) { next(e); }
});
router.post('/settings', async (req: AuthRequest, res, next) => {
  try { created(res, await prisma.platformSetting.create({ data: req.body })); } catch (e) { next(e); }
});

export default router;