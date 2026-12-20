import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, requireRole } from '../../middleware/auth';
import { ok } from '../../utils/response';
import * as wa from './whatsapp.service';

const router = Router();
router.use(authenticate, requireRole('SUPER_ADMIN'));

router.get('/status', async (_req: AuthRequest, res) => {
  ok(res, wa.getWaStatus());
});

router.post('/connect', async (req: AuthRequest, res, next) => {
  try {
    const wantFresh = !!req.body?.fresh;
    const s = await wa.connectWhatsApp({ fresh: wantFresh && !wa.getWaStatus().connected });
    ok(res, s, 'Connecting');
  } catch (e) { next(e); }
});

router.post('/disconnect', async (_req: AuthRequest, res, next) => {
  try {
    await wa.disconnectWhatsApp();
    ok(res, null, 'Disconnected');
  } catch (e) { next(e); }
});

router.post('/send-test', async (req: AuthRequest, res, next) => {
  try {
    const { to, message } = req.body;
    const ok2 = await wa.sendWhatsAppMessage(to, message || 'Test from PG Pro');
    ok(res, { sent: ok2 });
  } catch (e) { next(e); }
});

export default router;