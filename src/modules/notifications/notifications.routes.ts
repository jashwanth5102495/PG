import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { ok } from '../../utils/response';

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = tid ? { tenantId: tid } : {};
    const list = await prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 });
    ok(res, list);
  } catch (e) { next(e); }
});

router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const n = await prisma.notification.create({ data: { ...req.body, tenantId: tid } });
    ok(res, n);
  } catch (e) { next(e); }
});

export default router;