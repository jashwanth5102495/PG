import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError, ConflictError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  propertyId: z.string(),
  bedId: z.string(),
  tenantProfileId: z.string().optional(),
  expectedMoveIn: z.string(),
  reservationExpiry: z.string(),
  bookingAmount: z.number().min(0),
  notes: z.string().optional(),
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.property = { tenantId: tid };
    if (req.query.status) where.status = req.query.status;
    const bookings = await prisma.booking.findMany({ where, include: { bed: true, property: true, tenantProfile: true } });
    ok(res, bookings);
  } catch (e) { next(e); }
});

router.post('/', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const prop = await prisma.property.findUnique({ where: { id: req.body.propertyId } });
    if (!prop) throw new NotFoundError('Property not found');
    const tid = resolveTenantId(req);
    if (tid && prop.tenantId !== tid) throw new ForbiddenError();
    const bed = await prisma.bed.findUnique({ where: { id: req.body.bedId } });
    if (!bed || bed.bedStatus !== 'available') throw new ConflictError('Bed not available');
    // prevent overlapping active reservations
    const existing = await prisma.booking.findFirst({ where: { bedId: req.body.bedId, status: { in: ['pending', 'confirmed'] } } });
    if (existing) throw new ConflictError('Bed already reserved');
    const booking = await prisma.booking.create({
      data: {
        propertyId: req.body.propertyId,
        bedId: req.body.bedId,
        tenantProfileId: req.body.tenantProfileId,
        expectedMoveIn: new Date(req.body.expectedMoveIn),
        reservationExpiry: new Date(req.body.reservationExpiry),
        bookingAmount: req.body.bookingAmount,
        notes: req.body.notes,
        status: 'pending',
      },
    });
    // mark bed reserved
    await prisma.bed.update({ where: { id: req.body.bedId }, data: { bedStatus: 'reserved' } });
    created(res, booking);
  } catch (e) { next(e); }
});

router.post('/:id/confirm', async (req: AuthRequest, res, next) => {
  try {
    const b = await prisma.booking.findUnique({ where: { id: req.params.id as string } });
    if (!b) throw new NotFoundError();
    const updated = await prisma.booking.update({ where: { id: req.params.id as string }, data: { status: 'confirmed' } });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.post('/:id/cancel', async (req: AuthRequest, res, next) => {
  try {
    const b = await prisma.booking.findUnique({ where: { id: req.params.id as string } });
    if (!b) throw new NotFoundError();
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: b.id }, data: { status: 'cancelled' } });
      await tx.bed.update({ where: { id: b.bedId }, data: { bedStatus: 'available' } });
    });
    ok(res, null, 'Cancelled');
  } catch (e) { next(e); }
});

export default router;