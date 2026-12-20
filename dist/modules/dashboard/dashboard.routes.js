"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../../config/db");
const auth_1 = require("../../middleware/auth");
const response_1 = require("../../utils/response");
const fees_1 = require("../../utils/fees");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
router.get('/owner', async (req, res, next) => {
    try {
        const tid = (0, auth_1.resolveTenantId)(req);
        const propertyWhere = tid ? { tenantId: tid } : {};
        const properties = await db_1.prisma.property.findMany({ where: propertyWhere });
        const propertyIds = properties.map((p) => p.id);
        const beds = await db_1.prisma.bed.findMany({ where: { propertyId: { in: propertyIds } } });
        const occupied = beds.filter((b) => b.bedStatus === 'occupied').length;
        const tenants = await db_1.prisma.tenantProfile.findMany({ where: tid ? { tenantId: tid } : {} });
        const activeTenants = tenants.filter((t) => t.status === 'active').length;
        const invoices = await db_1.prisma.rentInvoice.findMany({ where: tid ? { tenantProfile: { tenantId: tid } } : {} });
        const fees = await (0, fees_1.getFeeSummary)(tid);
        const overdue = invoices.filter((i) => i.status === 'overdue' || (i.status !== 'paid' && new Date() > i.dueDate)).reduce((s, i) => s + Number(i.outstandingBalance), 0);
        (0, response_1.ok)(res, {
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
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
