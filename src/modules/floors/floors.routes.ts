import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError, ConflictError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const createFloorSchema = z.object({
  name: z.string().trim().min(1),
  floorNumber: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().optional()),
  description: z.preprocess(emptyToUndefined, z.string().optional()),
  status: z.string().default('active'),
});

const createFlatSchema = z.object({
  name: z.string().trim().min(1),
  number: z.preprocess(emptyToUndefined, z.string().optional()),
  description: z.preprocess(emptyToUndefined, z.string().optional()),
  status: z.string().default('active'),
  sharingCapacity: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(0).max(30).optional()),
  monthlyRentPerBed: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0).optional()),
});

async function checkPropertyAccess(req: AuthRequest, propertyId: string) {
  const prop = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!prop) throw new NotFoundError('Property not found');
  const tid = resolveTenantId(req);
  if (tid && prop.tenantId !== tid) throw new ForbiddenError();
  return prop;
}

async function checkFloorAccess(req: AuthRequest, floorId: string) {
  const floor = await prisma.floor.findUnique({ where: { id: floorId } });
  if (!floor) throw new NotFoundError('Floor not found');
  const prop = await prisma.property.findUnique({ where: { id: floor.propertyId } });
  const tid = resolveTenantId(req);
  if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
  return floor;
}

async function checkFlatAccess(req: AuthRequest, flatId: string) {
  const flat = await prisma.flat.findUnique({ where: { id: flatId } });
  if (!flat) throw new NotFoundError('Flat not found');
  const floor = await prisma.floor.findUnique({ where: { id: flat.floorId } });
  const prop = floor ? await prisma.property.findUnique({ where: { id: floor.propertyId } }) : null;
  const tid = resolveTenantId(req);
  if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
  return { flat, floor, prop };
}

router.get('/properties/:propertyId/floors', async (req: AuthRequest, res, next) => {
  try {
    await checkPropertyAccess(req, req.params.propertyId as string);
    const floors = await prisma.floor.findMany({
      where: { propertyId: req.params.propertyId as string },
      include: {
        flats: {
          orderBy: { createdAt: 'asc' },
          include: { rooms: { include: { beds: true } }, beds: true },
        },
        rooms: { include: { beds: true } },
      },
      orderBy: { floorNumber: 'asc' },
    });
    ok(res, floors);
  } catch (e) { next(e); }
});

router.post('/properties/:propertyId/floors', validate(createFloorSchema), async (req: AuthRequest, res, next) => {
  try {
    const propertyId = req.params.propertyId as string;
    await checkPropertyAccess(req, propertyId);
    let floorNumber = req.body.floorNumber;
    if (floorNumber === undefined) {
      const last = await prisma.floor.findFirst({ where: { propertyId }, orderBy: { floorNumber: 'desc' } });
      floorNumber = last ? last.floorNumber + 1 : 0;
    }
    const floor = await prisma.floor.create({
      data: { name: req.body.name, floorNumber, description: req.body.description, status: req.body.status, propertyId },
    });
    created(res, floor, 'Floor created');
  } catch (e) { next(e); }
});

router.get('/floors/:id', async (req: AuthRequest, res, next) => {
  try {
    const floor = await prisma.floor.findUnique({
      where: { id: req.params.id as string },
      include: { flats: { include: { rooms: { include: { beds: true } }, beds: true } }, rooms: { include: { beds: true } } },
    });
    if (!floor) throw new NotFoundError();
    const prop = await prisma.property.findUnique({ where: { id: floor.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
    ok(res, floor);
  } catch (e) { next(e); }
});

router.patch('/floors/:id', async (req: AuthRequest, res, next) => {
  try {
    const floor = await prisma.floor.findUnique({ where: { id: req.params.id as string } });
    if (!floor) throw new NotFoundError();
    const prop = await prisma.property.findUnique({ where: { id: floor.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
    const updated = await prisma.floor.update({ where: { id: req.params.id as string }, data: req.body });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.delete('/floors/:id', async (req: AuthRequest, res, next) => {
  try {
    const floorId = req.params.id as string;
    await checkFloorAccess(req, floorId);
    const busy = await prisma.bed.count({
      where: { floorId, bedStatus: { in: ['occupied', 'reserved'] } },
    });
    if (busy > 0) throw new ConflictError('This floor has occupied or reserved beds. Move those tenants first.');
    await prisma.floor.delete({ where: { id: floorId } });
    ok(res, null, 'Floor deleted');
  } catch (e) { next(e); }
});

// Flats
router.get('/floors/:floorId/flats', async (req: AuthRequest, res, next) => {
  try {
    const floorId = req.params.floorId as string;
    await checkFloorAccess(req, floorId);
    const flats = await prisma.flat.findMany({
      where: { floorId },
      include: { rooms: { include: { beds: true } }, beds: true },
      orderBy: { createdAt: 'asc' },
    });
    ok(res, flats);
  } catch (e) { next(e); }
});

router.post('/floors/:floorId/flats', validate(createFlatSchema), async (req: AuthRequest, res, next) => {
  try {
    const floorId = req.params.floorId as string;
    const floor = await checkFloorAccess(req, floorId);
    const sharing = req.body.sharingCapacity || 0;
    const rent = req.body.monthlyRentPerBed || 0;
    const flat = await prisma.$transaction(async (tx) => {
      const createdFlat = await tx.flat.create({
        data: { floorId, name: req.body.name, number: req.body.number, description: req.body.description, status: req.body.status },
      });
      if (sharing > 0) {
        const base = (req.body.number || req.body.name).trim().replace(/\s+/g, '-');
        for (let i = 0; i < sharing; i++) {
          await tx.bed.create({
            data: {
              propertyId: floor.propertyId,
              floorId,
              flatId: createdFlat.id,
              roomId: null,
              bedNumber: `${base}-${i + 1}`,
              monthlyRent: rent,
              bedStatus: 'available',
            },
          });
        }
      }
      return tx.flat.findUnique({ where: { id: createdFlat.id }, include: { rooms: true, beds: true } });
    });
    created(res, flat, sharing > 0 ? `Flat created with ${sharing} beds` : 'Flat created');
  } catch (e) { next(e); }
});

router.patch('/flats/:id', async (req: AuthRequest, res, next) => {
  try {
    await checkFlatAccess(req, req.params.id as string);
    const updated = await prisma.flat.update({ where: { id: req.params.id as string }, data: req.body });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.delete('/flats/:id', async (req: AuthRequest, res, next) => {
  try {
    const flatId = req.params.id as string;
    const { flat } = await checkFlatAccess(req, flatId);
    const busy = await prisma.bed.count({
      where: { OR: [{ room: { flatId: flat.id } }, { flatId: flat.id }], bedStatus: { in: ['occupied', 'reserved'] } },
    });
    if (busy > 0) throw new ConflictError('This flat has occupied or reserved beds. Move those tenants first.');
    await prisma.flat.delete({ where: { id: flatId } });
    ok(res, null, 'Flat deleted');
  } catch (e) { next(e); }
});

export default router;
