import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError, AppError, ConflictError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const createSchema = z.object({
  roomNumber: z.string().trim().min(1),
  roomType: z.string().min(1).default('custom'),
  sharingCapacity: z.number().int().min(1).default(1),
  monthlyRentPerBed: z.number().min(0).default(0),
  hasAttachedBathroom: z.boolean().default(false),
  hasBalcony: z.boolean().default(false),
  isAc: z.boolean().default(true),
  amenities: z.string().optional(),
  description: z.string().optional(),
  status: z.string().default('active'),
});

const createFlatRoomSchema = z.object({
  roomNumber: z.string().trim().min(1),
  sharingCapacity: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(1).max(30).default(1)),
  monthlyRentPerBed: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0).default(0)),
  roomType: z.preprocess(emptyToUndefined, z.string().optional()),
  description: z.preprocess(emptyToUndefined, z.string().optional()),
});

async function checkFloorAccess(req: AuthRequest, floorId: string) {
  const floor = await prisma.floor.findUnique({ where: { id: floorId } });
  if (!floor) throw new NotFoundError('Floor not found');
  const prop = await prisma.property.findUnique({ where: { id: floor.propertyId } });
  const tid = resolveTenantId(req);
  if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
  return floor;
}

async function checkRoomAccess(req: AuthRequest, roomId: string) {
  const room = await prisma.room.findUnique({ where: { id: roomId } });
  if (!room) throw new NotFoundError('Room not found');
  const floor = await prisma.floor.findUnique({ where: { id: room.floorId } });
  const prop = floor ? await prisma.property.findUnique({ where: { id: floor.propertyId } }) : null;
  const tid = resolveTenantId(req);
  if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
  return { room, floor, prop };
}

router.get('/floors/:floorId/rooms', async (req: AuthRequest, res, next) => {
  try {
    await checkFloorAccess(req, req.params.floorId as string);
    const rooms = await prisma.room.findMany({
      where: { floorId: req.params.floorId as string },
      include: { flat: true, beds: true },
    });
    ok(res, rooms);
  } catch (e) { next(e); }
});

router.post('/floors/:floorId/rooms', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    await checkFloorAccess(req, req.params.floorId as string);
    const room = await prisma.room.create({ data: { ...req.body, floorId: req.params.floorId as string } });
    created(res, room);
  } catch (e) { next(e); }
});

// Create a room inside a flat, with its beds, in one step
router.post('/flats/:flatId/rooms', validate(createFlatRoomSchema), async (req: AuthRequest, res, next) => {
  try {
    const flatId = req.params.flatId as string;
    const flat = await prisma.flat.findUnique({ where: { id: flatId } });
    if (!flat) throw new NotFoundError('Flat not found');
    const floor = await prisma.floor.findUnique({ where: { id: flat.floorId } });
    if (!floor) throw new NotFoundError('Floor not found');
    const prop = await prisma.property.findUnique({ where: { id: floor.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();

    const capacity = req.body.sharingCapacity || 1;
    const rent = req.body.monthlyRentPerBed || 0;
    const roomNumber = req.body.roomNumber;

    const result = await prisma.$transaction(async (tx) => {
      const room = await tx.room.create({
        data: {
          floorId: floor.id,
          flatId: flat.id,
          roomNumber,
          roomType: req.body.roomType || `${capacity} sharing`,
          sharingCapacity: capacity,
          monthlyRentPerBed: rent,
          description: req.body.description,
        },
      });
      for (let i = 0; i < capacity; i++) {
        await tx.bed.create({
          data: {
            propertyId: floor.propertyId,
            floorId: floor.id,
            roomId: room.id,
            bedNumber: `${roomNumber}-${i + 1}`,
            monthlyRent: rent,
            bedStatus: 'available',
          },
        });
      }
      return tx.room.findUnique({ where: { id: room.id }, include: { flat: true, beds: true } });
    });
    created(res, result, 'Room created');
  } catch (e) { next(e); }
});

router.get('/rooms/:id', async (req: AuthRequest, res, next) => {
  try {
    await checkRoomAccess(req, req.params.id as string);
    const room = await prisma.room.findUnique({ where: { id: req.params.id as string }, include: { flat: true, beds: true } });
    ok(res, room);
  } catch (e) { next(e); }
});

router.patch('/rooms/:id', async (req: AuthRequest, res, next) => {
  try {
    const { room } = await checkRoomAccess(req, req.params.id as string);
    const data: any = { ...req.body };
    if (data.sharingCapacity !== undefined && data.sharingCapacity !== null && data.sharingCapacity !== '') {
      data.sharingCapacity = Number(data.sharingCapacity);
      const activeBeds = await prisma.bed.count({ where: { roomId: room.id, bedStatus: { in: ['occupied', 'reserved'] } } });
      if (data.sharingCapacity < activeBeds) throw new AppError('Cannot reduce capacity below occupied/reserved beds', 400, 'CAPACITY_VIOLATION');
    } else {
      delete data.sharingCapacity;
    }
    if (data.monthlyRentPerBed !== undefined) data.monthlyRentPerBed = Number(data.monthlyRentPerBed);
    const updated = await prisma.room.update({ where: { id: req.params.id as string }, data, include: { flat: true, beds: true } });
    ok(res, updated);
  } catch (e) { next(e); }
});

router.delete('/rooms/:id', async (req: AuthRequest, res, next) => {
  try {
    const { room } = await checkRoomAccess(req, req.params.id as string);
    const busy = await prisma.bed.count({ where: { roomId: room.id, bedStatus: { in: ['occupied', 'reserved'] } } });
    if (busy > 0) throw new ConflictError('This room has occupied or reserved beds. Move those tenants first.');
    await prisma.room.delete({ where: { id: room.id } });
    ok(res, null, 'Room deleted');
  } catch (e) { next(e); }
});

export default router;
