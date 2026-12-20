import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  propertyId: z.string().optional(),
  floorId: z.string().optional(),
  roomId: z.string().optional(),
  tenantProfileId: z.string().optional(),
  title: z.string().min(1),
  description: z.string().min(1),
  category: z.string(),
  priority: z.string().default('medium'),
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.property = { tenantId: tid };
    if (req.query.status) where.status = req.query.status;
    const list = await prisma.complaint.findMany({ where, orderBy: { createdAt: 'desc' } });
    ok(res, list);
  } catch (e) { next(e); }
});

router.post('/', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const c = await prisma.complaint.create({ data: { ...req.body, createdBy: req.user!.id, status: 'open' } });
    created(res, c);
  } catch (e) { next(e); }
});

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const updated = await prisma.complaint.update({ where: { id: req.params.id as string }, data: req.body });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.post('/:id/comments', async (req: AuthRequest, res, next) => {
  try {
    const cm = await prisma.complaintComment.create({ data: { complaintId: req.params.id as string, userId: req.user!.id, comment: req.body.comment } });
    created(res, cm);
  } catch (e) { next(e); }
});

export default router;