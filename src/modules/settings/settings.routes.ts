import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { ok } from '../../utils/response';

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const list = await prisma.ownerSettings.findMany({ where: tid ? { tenantId: tid } : {} });
    ok(res, list);
  } catch (e) { next(e); }
});

router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    if (!tid) return res.status(400).json({ success: false, message: 'tenantId required' });
    const s = await prisma.ownerSettings.upsert({
      where: { tenantId_key: { tenantId: tid, key: req.body.key } },
      update: { value: req.body.value },
      create: { tenantId: tid, key: req.body.key, value: req.body.value },
    });
    ok(res, s);
  } catch (e) { next(e); }
});

function parsePrices(v?: string): Record<string, number> {
  try {
    const p = JSON.parse(v || '{}');
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}

// Sharing-wise price per bed set by the owner (1 to 10 sharing)
router.get('/sharing-prices', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    if (!tid) return ok(res, {});
    const row = await prisma.ownerSettings.findUnique({
      where: { tenantId_key: { tenantId: tid, key: 'sharing_prices' } },
    });
    ok(res, parsePrices(row?.value));
  } catch (e) { next(e); }
});

router.post('/sharing-prices', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    if (!tid) return res.status(400).json({ success: false, message: 'tenantId required' });
    const prices = req.body?.prices;
    if (!prices || typeof prices !== 'object' || Array.isArray(prices)) {
      return res.status(400).json({ success: false, message: 'prices required' });
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(prices)) {
      const n = Number(k);
      const p = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 10) {
        return res.status(400).json({ success: false, message: 'Sharing must be between 1 and 10' });
      }
      if (isNaN(p) || p < 0) {
        return res.status(400).json({ success: false, message: 'Price must be 0 or more' });
      }
      clean[String(n)] = p;
    }
    await prisma.ownerSettings.upsert({
      where: { tenantId_key: { tenantId: tid, key: 'sharing_prices' } },
      update: { value: JSON.stringify(clean) },
      create: { tenantId: tid, key: 'sharing_prices', value: JSON.stringify(clean) },
    });
    ok(res, clean, 'Prices saved');
  } catch (e) { next(e); }
});

export default router;