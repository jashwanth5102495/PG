import { Router } from 'express';
import { prisma } from '../../config/db';
import { authenticate, AuthRequest, resolveTenantId } from '../../middleware/auth';
import { ok } from '../../utils/response';
import { getFeeSummary } from '../../utils/fees';

const router = Router();
router.use(authenticate);

router.get('/owner', async (req: AuthRequest, res, next) => {
  try {
    const tid = resolveTenantId(req);
    const propertyWhere = tid ? { tenantId: tid } : {};
    const properties = await prisma.property.findMany({ where: propertyWhere });
    const propertyIds = properties.map((p) => p.id);
    const beds = await prisma.bed.findMany({ where: { propertyId: { in: propertyIds } } });
    const occupied = beds.filter((b) => b.bedStatus === 'occupied').length;
    const tenants = await prisma.tenantProfile.findMany({ where: tid ? { tenantId: tid } : {} });
    const activeTenants = tenants.filter((t) => t.status === 'active').length;
    const invoices = await prisma.rentInvoice.findMany({ where: tid ? { tenantProfile: { tenantId: tid } } : {} });
    const fees = await getFeeSummary(tid);
    const overdue = invoices.filter((i) => i.status === 'overdue' || (i.status !== 'paid' && new Date() > i.dueDate)).reduce((s, i) => s + Number(i.outstandingBalance), 0);
    ok(res, {
      totalProperties: properties.length,
      totalBeds: beds.length,
      occupiedBeds: occupied,
      availableBeds: beds.filter((b) => b.bedStatus === 'available').length,
      reservedBeds: beds.filter((b) => b.bedStatus === 'reserved').length,
      maintenanceBeds: beds.filter((b) => b.bedStatus === 'maintenance').length,
      occupancyPct: beds.length ? Math.round((occupied / beds.length) * 100) : 0,
      totalTenants: tenants.length,
      activeTenants,
      rentCollectedThisMonth: fees.totalPaid,
      rentPendingThisMonth: fees.totalDue,
      totalFee: fees.totalFee,
      overdueRent: overdue,
    });
  } catch (e) { next(e); }
});

export default router;