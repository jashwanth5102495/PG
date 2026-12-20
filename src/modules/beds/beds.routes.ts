import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError, ConflictError, AppError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  bedNumber: z.string().trim().min(1).optional(),
  monthlyRent: z.coerce.number().min(0).optional(),
  bedStatus: z.string().default('available'),
});

async function checkRoomAccess(req: AuthRequest, roomId: string) {
  const room = await prisma.room.findUnique({ where: { id: roomId } });
  if (!room) throw new NotFoundError('Room not found');
  const floor = await prisma.floor.findUnique({ where: { id: room.floorId } });
  const prop = floor ? await prisma.property.findUnique({ where: { id: floor.propertyId } }) : null;
  const tid = resolveTenantId(req);
  if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
  return { room, floor, prop };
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

router.get('/rooms/:roomId/beds', async (req: AuthRequest, res, next) => {
  try {
    await checkRoomAccess(req, req.params.roomId as string);
    const beds = await prisma.bed.findMany({ where: { roomId: req.params.roomId as string } });
    ok(res, beds);
  } catch (e) { next(e); }
});

router.post('/rooms/:roomId/beds', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const { room, floor, prop } = await checkRoomAccess(req, req.params.roomId as string);
    const existing = await prisma.bed.findMany({ where: { roomId: room.id }, select: { bedNumber: true } });
    const used = new Set(existing.map((b) => b.bedNumber));
    let bedNumber = req.body.bedNumber;
    if (!bedNumber) {
      let n = existing.length + 1;
      while (used.has(`${room.roomNumber}-${n}`)) n += 1;
      bedNumber = `${room.roomNumber}-${n}`;
    }
    if (used.has(bedNumber)) throw new ConflictError('A bed with this number already exists in the room');
    // Owners add beds directly: grow the room capacity when needed.
    if (existing.length >= room.sharingCapacity) {
      await prisma.room.update({ where: { id: room.id }, data: { sharingCapacity: existing.length + 1 } });
    }
    const bed = await prisma.bed.create({
      data: {
        bedNumber,
        monthlyRent: req.body.monthlyRent ?? room.monthlyRentPerBed,
        bedStatus: req.body.bedStatus || 'available',
        propertyId: prop!.id,
        floorId: floor!.id,
        roomId: room.id,
      },
    });
    created(res, bed, 'Bed added');
  } catch (e) { next(e); }
});

// Add a bed directly to a flat (no room needed)
router.post('/flats/:flatId/beds', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const { flat, floor, prop } = await checkFlatAccess(req, req.params.flatId as string);
    const existing = await prisma.bed.findMany({ where: { flatId: flat.id, roomId: null }, select: { bedNumber: true } });
    const used = new Set(existing.map((b) => b.bedNumber));
    const base = (flat.number || flat.name).trim().replace(/\s+/g, '-');
    let bedNumber = req.body.bedNumber;
    if (!bedNumber) {
      let n = existing.length + 1;
      while (used.has(`${base}-${n}`)) n += 1;
      bedNumber = `${base}-${n}`;
    }
    if (used.has(bedNumber)) throw new ConflictError('A bed with this number already exists in the flat');
    const bed = await prisma.bed.create({
      data: {
        bedNumber,
        monthlyRent: req.body.monthlyRent ?? 0,
        bedStatus: req.body.bedStatus || 'available',
        propertyId: prop!.id,
        floorId: floor!.id,
        flatId: flat.id,
        roomId: null,
      },
    });
    created(res, bed, 'Bed added');
  } catch (e) { next(e); }
});

const updateBedSchema = z.object({
  bedNumber: z.string().trim().min(1).optional(),
  monthlyRent: z.coerce.number().min(0).optional(),
  bedStatus: z.enum(['available', 'reserved', 'maintenance', 'inactive']).optional(),
});

async function checkBedAccess(req: AuthRequest, bedId: string) {
  const bed = await prisma.bed.findUnique({ where: { id: bedId } });
  if (!bed) throw new NotFoundError('Bed not found');
  const prop = await prisma.property.findUnique({ where: { id: bed.propertyId } });
  const tid = resolveTenantId(req);
  if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
  return bed;
}

// Edit bed label, rent or status (not allowed while a tenant is on the bed)
router.patch('/beds/:id', validate(updateBedSchema), async (req: AuthRequest, res, next) => {
  try {
    const id = req.params.id as string;
    const bed = await checkBedAccess(req, id);
    if (bed.bedStatus === 'occupied' && (req.body.bedNumber || req.body.bedStatus)) {
      throw new ConflictError('This bed is allotted to a tenant. Remove the tenant first.');
    }
    if (req.body.bedNumber && req.body.bedNumber !== bed.bedNumber) {
      const clash = bed.roomId
        ? await prisma.bed.findFirst({ where: { roomId: bed.roomId, bedNumber: req.body.bedNumber, NOT: { id } } })
        : await prisma.bed.findFirst({ where: { flatId: bed.flatId, roomId: null, bedNumber: req.body.bedNumber, NOT: { id } } });
      if (clash) throw new ConflictError('A bed with this number already exists in the room or flat');
    }
    const updated = await prisma.bed.update({
      where: { id },
      data: {
        ...(req.body.bedNumber !== undefined ? { bedNumber: req.body.bedNumber } : {}),
        ...(req.body.monthlyRent !== undefined ? { monthlyRent: req.body.monthlyRent } : {}),
        ...(req.body.bedStatus !== undefined ? { bedStatus: req.body.bedStatus } : {}),
      },
      include: { room: { include: { flat: true } }, flat: true, floor: true, property: true, currentTenant: true },
    });
    ok(res, updated, 'Bed updated');
  } catch (e) { next(e); }
});

// Remove the tenant from a bed: end the active allocation and mark tenant checked out
router.post('/beds/:id/remove-tenant', async (req: AuthRequest, res, next) => {
  try {
    const id = req.params.id as string;
    const bed = await prisma.bed.findUnique({ where: { id } });
    if (!bed) throw new NotFoundError('Bed not found');
    const prop = await prisma.property.findUnique({ where: { id: bed.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
    if (!bed.currentTenantId) throw new AppError('This bed has no tenant', 400);
    const tenantId = bed.currentTenantId;
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.bedAllocation.updateMany({
        where: { bedId: id, tenantProfileId: tenantId, status: 'active' },
        data: { status: 'completed' },
      });
      await tx.bed.update({
        where: { id },
        data: { bedStatus: 'available', currentTenantId: null, availabilityDate: now },
      });
      await tx.tenantProfile.update({
        where: { id: tenantId },
        data: { status: 'checked_out' },
      });
    });
    ok(res, null, 'Tenant removed from bed');
  } catch (e) { next(e); }
});

router.delete('/beds/:id', async (req: AuthRequest, res, next) => {
  try {
    const bed = await prisma.bed.findUnique({ where: { id: req.params.id as string } });
    if (!bed) throw new NotFoundError('Bed not found');
    const prop = await prisma.property.findUnique({ where: { id: bed.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
    if (bed.bedStatus === 'occupied' || bed.bedStatus === 'reserved') {
      throw new ConflictError('This bed is occupied or reserved. Move the tenant first.');
    }
    const history = await prisma.bedAllocation.count({ where: { bedId: bed.id } });
    const invoices = await prisma.rentInvoice.count({ where: { bedId: bed.id } });
    if (history > 0 || invoices > 0) {
      throw new ConflictError('This bed has past tenant or payment records, so it cannot be deleted.');
    }
    await prisma.bed.delete({ where: { id: bed.id } });
    ok(res, null, 'Bed deleted');
  } catch (e) { next(e); }
});

// Availability dashboard
router.get('/beds/availability', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.property = { tenantId: tid };
    if (req.query.propertyId) where.propertyId = req.query.propertyId;
    if (req.query.floorId) where.floorId = req.query.floorId;
    if (req.query.roomId) where.roomId = req.query.roomId;
    if (req.query.bedStatus) where.bedStatus = req.query.bedStatus;
    const beds = await prisma.bed.findMany({ where, include: { room: { include: { flat: true } }, flat: true, floor: true, property: true, currentTenant: true } });
    ok(res, beds);
  } catch (e) { next(e); }
});

router.patch('/beds/:id/status', async (req: AuthRequest, res, next) => {
  try {
    const bed = await prisma.bed.findUnique({ where: { id: req.params.id as string } });
    if (!bed) throw new NotFoundError();
    const prop = await prisma.property.findUnique({ where: { id: bed.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
    if (req.body.bedStatus === 'occupied' && bed.bedStatus !== 'available') {
      // allow only if same; else conflict
    }
    const updated = await prisma.bed.update({ where: { id: req.params.id as string }, data: { bedStatus: req.body.bedStatus } });
    ok(res, updated);
  } catch (e) { next(e); }
});

// Allocate bed to tenant
const allocateSchema = z.object({
  tenantProfileId: z.string().optional(),
  newTenant: z.object({
    fullName: z.string().min(2),
    mobileNumber: z.string().min(8),
    email: z.string().email().optional(),
  }).optional(),
  moveInDate: z.string(),
  rentAmount: z.number().min(0),
  securityDeposit: z.number().min(0).default(0),
  notes: z.string().optional(),
});

router.post('/beds/:id/allocate', validate(allocateSchema), async (req: AuthRequest, res, next) => {
  try {
    const bed = await prisma.bed.findUnique({ where: { id: req.params.id as string } });
    if (!bed) throw new NotFoundError('Bed not found');
    const prop = await prisma.property.findUnique({ where: { id: bed.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();
    if (bed.bedStatus !== 'available' && bed.bedStatus !== 'reserved') throw new ConflictError('Bed not available for allocation');
    // resolve tenant
    let tenantId = req.body.tenantProfileId;
    if (!tenantId && req.body.newTenant) {
      const t = await prisma.tenantProfile.create({
        data: {
          tenantId: prop!.tenantId,
          fullName: req.body.newTenant.fullName,
          mobileNumber: req.body.newTenant.mobileNumber,
          email: req.body.newTenant.email,
          status: 'active',
          moveInDate: new Date(req.body.moveInDate),
        },
      });
      tenantId = t.id;
    }
    if (!tenantId) throw new AppError('tenantProfileId or newTenant required');

    // transaction: allocate
    const result = await prisma.$transaction(async (tx) => {
      // prevent double allocation
      const fresh = await tx.bed.findUnique({ where: { id: bed.id } });
      if (fresh?.currentTenantId) throw new ConflictError('Bed already occupied');
      const tenant = await tx.tenantProfile.findUnique({ where: { id: tenantId } });
      if (!tenant) throw new NotFoundError('Tenant not found');
      // update bed
      await tx.bed.update({
        where: { id: bed.id },
        data: { bedStatus: 'occupied', currentTenantId: tenantId, allocationDate: new Date(req.body.moveInDate), monthlyRent: req.body.rentAmount },
      });
      // allocation record
      const alloc = await tx.bedAllocation.create({
        data: {
          bedId: bed.id,
          tenantProfileId: tenantId,
          moveInDate: new Date(req.body.moveInDate),
          rentAmount: req.body.rentAmount,
          securityDeposit: req.body.securityDeposit,
          status: 'active',
          notes: req.body.notes,
        },
      });
      // update tenant status
      await tx.tenantProfile.update({ where: { id: tenantId }, data: { status: 'active', moveInDate: new Date(req.body.moveInDate) } });
      // deposit
      if (req.body.securityDeposit > 0) {
        await tx.depositTransaction.create({
          data: { tenantProfileId: tenantId, amount: req.body.securityDeposit, collectedAt: new Date(), refundable: true },
        });
      }
      return alloc;
    });
    created(res, result, 'Bed allocated');
  } catch (e) { next(e); }
});

// Transfer bed
const transferSchema = z.object({
  newBedId: z.string(),
  transferDate: z.string(),
  reason: z.string().optional(),
  rentAdjustment: z.number().optional(),
});

router.post('/beds/:id/transfer', validate(transferSchema), async (req: AuthRequest, res, next) => {
  try {
    const oldBed = await prisma.bed.findUnique({ where: { id: req.params.id as string } });
    if (!oldBed || !oldBed.currentTenantId) throw new AppError('Bed has no current tenant', 400);
    const newBed = await prisma.bed.findUnique({ where: { id: req.body.newBedId } });
    if (!newBed) throw new NotFoundError('New bed not found');
    if (newBed.bedStatus !== 'available' && newBed.bedStatus !== 'reserved') throw new ConflictError('New bed not available');
    const prop = await prisma.property.findUnique({ where: { id: oldBed.propertyId } });
    const tid = resolveTenantId(req);
    if (tid && prop?.tenantId !== tid) throw new ForbiddenError();

    const result = await prisma.$transaction(async (tx) => {
      const tenantId = oldBed.currentTenantId!;
      // close old allocation
      await tx.bedAllocation.updateMany({ where: { bedId: oldBed.id, tenantProfileId: tenantId, status: 'active' }, data: { status: 'transferred' } });
      // mark old bed available
      await tx.bed.update({ where: { id: oldBed.id }, data: { bedStatus: 'available', currentTenantId: null, availabilityDate: new Date(req.body.transferDate) } });
      // occupy new bed
      await tx.bed.update({ where: { id: newBed.id }, data: { bedStatus: 'occupied', currentTenantId: tenantId, allocationDate: new Date(req.body.transferDate), monthlyRent: req.body.rentAdjustment ?? newBed.monthlyRent } });
      // new allocation
      const alloc = await tx.bedAllocation.create({
        data: { bedId: newBed.id, tenantProfileId: tenantId, moveInDate: new Date(req.body.transferDate), rentAmount: req.body.rentAdjustment ?? newBed.monthlyRent, securityDeposit: 0, status: 'active', notes: req.body.reason },
      });
      return alloc;
    });
    created(res, result, 'Transferred');
  } catch (e) { next(e); }
});

export default router;