import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError } from '../../utils/errors';

const router = Router();
router.use(authenticate);
router.use(requireRole('SUPER_ADMIN', 'PG_OWNER', 'STAFF'));

const createSchema = z.object({
  name: z.string().min(2),
  code: z.string().min(2),
  address: z.string().min(2),
  city: z.string().min(1),
  state: z.string().optional(),
  pinCode: z.string().optional(),
  contactNumber: z.string().optional(),
  propertyManager: z.string().optional(),
  description: z.string().optional(),
  status: z.string().default('active'),
  tenantId: z.string().optional(),
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.tenantId = tid;
    const properties = await prisma.property.findMany({ where, orderBy: { createdAt: 'desc' } });
    ok(res, properties);
  } catch (e) { next(e); }
});

router.post('/', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req) || req.body.tenantId;
    if (!tid) throw new ForbiddenError('tenantId required');
    const { tenantId: _t, ...data } = req.body;
    const prop = await prisma.property.create({ data: { ...data, tenantId: tid } });
    created(res, prop);
  } catch (e) { next(e); }
});

router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const prop = await prisma.property.findUnique({ where: { id: req.params.id as string } });
    if (!prop) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && prop.tenantId !== tid) throw new ForbiddenError();
    ok(res, prop);
  } catch (e) { next(e); }
});

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const prop = await prisma.property.findUnique({ where: { id: req.params.id as string } });
    if (!prop) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && prop.tenantId !== tid) throw new ForbiddenError();
    const updated = await prisma.property.update({ where: { id: req.params.id as string }, data: req.body });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.delete('/:id', async (req: AuthRequest, res, next) => {
  try {
    const prop = await prisma.property.findUnique({ where: { id: req.params.id as string }, include: { beds: true } });
    if (!prop) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && prop.tenantId !== tid) throw new ForbiddenError();
    // soft: archive instead of delete if occupied
    const occupied = prop.beds.some((b) => b.bedStatus === 'occupied');
    if (occupied) {
      await prisma.property.update({ where: { id: req.params.id as string }, data: { status: 'archived' } });
      ok(res, null, 'Property archived (occupied inventory preserved)');
    } else {
      await prisma.property.delete({ where: { id: req.params.id as string } });
      ok(res, null, 'Deleted');
    }
  } catch (e) { next(e); }
});

export default router;