import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  propertyId: z.string().optional(),
  category: z.string(),
  title: z.string().min(1),
  amount: z.number().min(0),
  date: z.string(),
  paymentMethod: z.string().optional(),
  vendor: z.string().optional(),
  description: z.string().optional(),
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.property = { tenantId: tid };
    if (req.query.propertyId) where.propertyId = req.query.propertyId;
    if (req.query.category) where.category = req.query.category;
    const expenses = await prisma.expense.findMany({ where, orderBy: { date: 'desc' } });
    ok(res, expenses);
  } catch (e) { next(e); }
});

router.post('/', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const data = { ...req.body, date: new Date(req.body.date), recordedBy: req.user!.id };
    const e = await prisma.expense.create({ data });
    created(res, e);
  } catch (e) { next(e); }
});

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const e = await prisma.expense.findUnique({ where: { id: req.params.id as string } });
    if (!e) throw new NotFoundError();
    const updated = await prisma.expense.update({ where: { id: req.params.id as string }, data: req.body });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.delete('/:id', async (req: AuthRequest, res, next) => {
  try {
    await prisma.expense.delete({ where: { id: req.params.id as string } });
    ok(res, null, 'Deleted');
  } catch (e) { next(e); }
});

export default router;