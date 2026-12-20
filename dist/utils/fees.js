"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getFeeSummary = getFeeSummary;
const db_1 = require("../config/db");
// Fee collection summary: total fee, total paid and pending per active tenant.
async function getFeeSummary(tid) {
    const where = { status: { in: ['active', 'notice_period'] } };
    if (tid)
        where.tenantId = tid;
    const tenants = await db_1.prisma.tenantProfile.findMany({
        where,
        include: {
            currentBed: { select: { monthlyRent: true } },
            allocations: { where: { status: 'active' }, orderBy: { moveInDate: 'desc' }, take: 1, select: { rentAmount: true } },
        },
        orderBy: { createdAt: 'asc' },
    });
    const ids = tenants.map((t) => t.id);
    const payments = ids.length
        ? await db_1.prisma.payment.findMany({ where: { tenantProfileId: { in: ids } }, select: { tenantProfileId: true, amount: true } })
        : [];
    const paidMap = new Map();
    for (const p of payments)
        paidMap.set(p.tenantProfileId, (paidMap.get(p.tenantProfileId) || 0) + Number(p.amount));
    const rows = tenants.map((t) => {
        const fee = Number(t.feeAmount || 0) || Number(t.allocations[0]?.rentAmount || 0) || Number(t.currentBed?.monthlyRent || 0);
        const paid = paidMap.get(t.id) || 0;
        const due = Math.max(0, fee - paid);
        return { id: t.id, fullName: t.fullName, mobileNumber: t.mobileNumber, status: t.status, fee, paid, due };
    });
    const totalFee = rows.reduce((s, r) => s + r.fee, 0);
    const totalPaid = rows.reduce((s, r) => s + Math.min(r.paid, r.fee), 0);
    const totalDue = rows.reduce((s, r) => s + r.due, 0);
    return { totalFee, totalPaid, totalDue, tenants: rows };
}
