import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { ok } from '../../utils/response';
import { NotFoundError, ForbiddenError } from '../../utils/errors';
import { getFeeSummary } from '../../utils/fees';

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = tid ? { tenantProfile: { tenantId: tid } } : {};
    if (req.query.propertyId) where.tenantProfile = { ...where.tenantProfile, /* property via bed */ };
    const list = await prisma.payment.findMany({ where, include: { tenantProfile: true }, orderBy: { paymentDate: 'desc' } });
    ok(res, list);
  } catch (e) { next(e); }
});

// Fee collection summary: total fee, collected and pending per tenant
router.get('/fee-summary', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const summary = await getFeeSummary(tid);
    ok(res, summary);
  } catch (e) { next(e); }
});

router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const p = await prisma.payment.findUnique({ where: { id: req.params.id as string }, include: { tenantProfile: true, allocations: true } });
    if (!p) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && p.tenantProfile.tenantId !== tid) throw new ForbiddenError();
    ok(res, p);
  } catch (e) { next(e); }
});

export default router;