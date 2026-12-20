import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { ok, created } from '../../utils/response';
import { NotFoundError, ForbiddenError, ConflictError, AppError } from '../../utils/errors';

const router = Router();
router.use(authenticate);

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const createSchema = z.object({
  fullName: z.string().trim().min(2),
  gender: z.preprocess(emptyToUndefined, z.string().optional()),
  dateOfBirth: z.preprocess(emptyToUndefined, z.string().optional()),
  mobileNumber: z.string().trim().min(8),
  email: z.preprocess(emptyToUndefined, z.string().email().optional()),
  permanentAddress: z.preprocess(emptyToUndefined, z.string().optional()),
  emergencyContact: z.preprocess(emptyToUndefined, z.string().optional()),
  guardianContact: z.preprocess(emptyToUndefined, z.string().optional()),
  occupation: z.preprocess(emptyToUndefined, z.string().optional()),
  description: z.preprocess(emptyToUndefined, z.string().optional()),
  identityDocumentType: z.preprocess(emptyToUndefined, z.string().optional()),
  identityDocumentNumber: z.preprocess(emptyToUndefined, z.string().optional()),
  aadharNumber: z.preprocess(emptyToUndefined, z.string().optional()),
  aadharPhotoPath: z.preprocess(emptyToUndefined, z.string().optional()),
  passportPhotoPath: z.preprocess(emptyToUndefined, z.string().optional()),
  moveInDate: z.preprocess(emptyToUndefined, z.string().optional()),
  agreementStartDate: z.preprocess(emptyToUndefined, z.string().optional()),
  agreementEndDate: z.preprocess(emptyToUndefined, z.string().optional()),
  noticePeriodDays: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().optional()),
  status: z.string().default('active'),
  // optional bed allocation at creation time
  bedId: z.preprocess(emptyToUndefined, z.string().optional()),
  rentAmount: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0).optional()),
  feeAmount: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0).optional()),
  securityDeposit: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0).optional()),
  notes: z.preprocess(emptyToUndefined, z.string().optional()),
});

const bedInclude = {
  currentBed: {
    include: { room: { include: { flat: true } }, flat: true, floor: true, property: true },
  },
};

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const where: any = {};
    if (tid) where.tenantId = tid;
    if (req.query.status) where.status = req.query.status;
    const tenants = await prisma.tenantProfile.findMany({ where, include: bedInclude, orderBy: { createdAt: 'desc' } });
    ok(res, tenants);
  } catch (e) { next(e); }
});

router.post('/', validate(createSchema), async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    if (!tid) throw new ForbiddenError('tenantId required');
    const body: any = { ...req.body };
    const { bedId, rentAmount, securityDeposit, notes, feeAmount, ...rest } = body;
    const data: any = { ...rest, tenantId: tid, feeAmount: feeAmount ?? 0 };
    if (data.dateOfBirth) data.dateOfBirth = new Date(data.dateOfBirth);
    if (data.moveInDate) data.moveInDate = new Date(data.moveInDate);
    if (data.agreementStartDate) data.agreementStartDate = new Date(data.agreementStartDate);
    if (data.agreementEndDate) data.agreementEndDate = new Date(data.agreementEndDate);
    if (data.aadharNumber && !data.identityDocumentNumber) data.identityDocumentNumber = data.aadharNumber;
    if (data.aadharNumber && !data.identityDocumentType) data.identityDocumentType = 'aadhaar';
    delete data.aadharNumber;
    delete data.bedId;
    delete data.rentAmount;
    delete data.securityDeposit;
    delete data.notes;
    delete data.status;
    delete data.occupation;
    delete data.description;

    if (bedId) {
      const bed = await prisma.bed.findUnique({ where: { id: bedId } });
      if (!bed) throw new NotFoundError('Bed not found');
      const prop = await prisma.property.findUnique({ where: { id: bed.propertyId } });
      if (!prop || prop.tenantId !== tid) throw new ForbiddenError();
      if (bed.bedStatus !== 'available' && bed.bedStatus !== 'reserved') throw new ConflictError('Bed is not available');
      const moveIn = data.moveInDate || new Date();
      const rent = rentAmount ?? feeAmount ?? Number(bed.monthlyRent);
      const dep = securityDeposit ?? 0;
      if (feeAmount === undefined) data.feeAmount = rent;
      const result = await prisma.$transaction(async (tx) => {
        const tenant = await tx.tenantProfile.create({ data: { ...data, status: 'active', moveInDate: moveIn } });
        await tx.bed.update({
          where: { id: bed.id },
          data: { bedStatus: 'occupied', currentTenantId: tenant.id, allocationDate: moveIn, monthlyRent: rent },
        });
        await tx.bedAllocation.create({
          data: { bedId: bed.id, tenantProfileId: tenant.id, moveInDate: moveIn, rentAmount: rent, securityDeposit: dep, status: 'active', notes },
        });
        if (dep > 0) {
          await tx.depositTransaction.create({
            data: { tenantProfileId: tenant.id, amount: dep, collectedAt: new Date(), refundable: true },
          });
        }
        return tx.tenantProfile.findUnique({ where: { id: tenant.id }, include: bedInclude });
      });
      return created(res, result, 'Tenant added and bed allocated');
    }

    const t = await prisma.tenantProfile.create({ data, include: bedInclude });
    created(res, t, 'Tenant added');
  } catch (e) { next(e); }
});

router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const t = await prisma.tenantProfile.findUnique({ where: { id: req.params.id as string }, include: { ...bedInclude, allocations: true, invoices: true, payments: true } });
    if (!t) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && t.tenantId !== tid) throw new ForbiddenError();
    ok(res, t);
  } catch (e) { next(e); }
});

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const t = await prisma.tenantProfile.findUnique({ where: { id: req.params.id as string } });
    if (!t) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && t.tenantId !== tid) throw new ForbiddenError();
    const data = { ...req.body };
    if (data.dateOfBirth) data.dateOfBirth = new Date(data.dateOfBirth);
    if (data.moveInDate) data.moveInDate = new Date(data.moveInDate);
    if (data.agreementStartDate) data.agreementStartDate = new Date(data.agreementStartDate);
    if (data.agreementEndDate) data.agreementEndDate = new Date(data.agreementEndDate);
    if (data.email === '') delete data.email;
    const updated = await prisma.tenantProfile.update({ where: { id: req.params.id as string }, data, include: bedInclude });
    ok(res, updated);
  } catch (e) { next(e); }
});

// checkout
router.post('/:id/check-out', async (req: AuthRequest, res, next) => {
  try {
    const t = await prisma.tenantProfile.findUnique({ where: { id: req.params.id as string } });
    if (!t) throw new NotFoundError();
    const tid = resolveTenantId(req);
    if (tid && t.tenantId !== tid) throw new ForbiddenError();
    const { moveOutDate, deductions } = req.body;
    const alloc = await prisma.bedAllocation.findFirst({ where: { tenantProfileId: t.id, status: 'active' } });
    const bed = alloc ? await prisma.bed.findUnique({ where: { id: alloc.bedId } }) : null;
    const result = await prisma.$transaction(async (tx) => {
      if (alloc) await tx.bedAllocation.update({ where: { id: alloc.id }, data: { status: 'completed' } });
      if (bed) await tx.bed.update({ where: { id: bed.id }, data: { bedStatus: 'available', currentTenantId: null, availabilityDate: new Date(moveOutDate || new Date()) } });
      await tx.tenantProfile.update({ where: { id: t.id }, data: { status: 'checked_out' } });
      const deposits = await tx.depositTransaction.findMany({ where: { tenantProfileId: t.id, refunded: false } });
      const totalDep = deposits.reduce((s, d) => s + Number(d.amount), 0);
      const ded = (deductions || []).reduce((s: number, x: any) => s + Number(x.amount || 0), 0);
      const refund = Math.max(0, totalDep - ded);
      for (const d of deposits) await tx.depositTransaction.update({ where: { id: d.id }, data: { refunded: true, refundedAt: new Date(), deductionReason: JSON.stringify(deductions || []) } });
      await tx.tenantNotice.create({ data: { tenantProfileId: t.id, noticeDate: new Date(), intendedMoveOut: new Date(moveOutDate || new Date()), actualMoveOut: new Date(moveOutDate || new Date()), rentSettled: true, depositRefunded: true, deductions: deductions || [] } });
      return { refund, totalDep, deductions: ded };
    });
    ok(res, result, 'Checked out');
  } catch (e) { next(e); }
});

export default router;
