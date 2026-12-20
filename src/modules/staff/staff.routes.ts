import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  userId: z.string(),
  propertyId: z.string().optional(),
  role: z.string(),
  permissions: z.array(z.string()).default([]),
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.user = { tenantId: tid };
    const list = await prisma.staffAssignment.findMany({ where, include: { user: true } });
    ok(res, list);
  } catch (e) { next(e); }
});

router.post('/', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const sa = await prisma.staffAssignment.create({ data: { ...req.body, permissions: req.body.permissions } });
    created(res, sa);
  } catch (e) { next(e); }
});

export default router;