"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = authenticate;
exports.requireRole = requireRole;
exports.requireTenant = requireTenant;
exports.resolveTenantId = resolveTenantId;
exports.loadUser = loadUser;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const env_1 = require("../config/env");
const db_1 = require("../config/db");
const errors_1 = require("../utils/errors");
function authenticate(req, res, next) {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer '))
        return next(new errors_1.UnauthorizedError());
    const token = header.slice(7);
    try {
        const payload = jsonwebtoken_1.default.verify(token, env_1.env.accessSecret);
        req.user = { id: payload.id, email: payload.email, role: payload.role, tenantId: payload.tenantId ?? null };
        next();
    }
    catch {
        next(new errors_1.UnauthorizedError('Invalid or expired token'));
    }
}
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user)
            return next(new errors_1.UnauthorizedError());
        if (!roles.includes(req.user.role))
            return next(new errors_1.ForbiddenError());
        next();
    };
}
function requireTenant(req, res, next) {
    if (req.user?.role === 'SUPER_ADMIN')
        return next();
    if (!req.user?.tenantId)
        return next(new errors_1.ForbiddenError('No tenant workspace'));
    next();
}
// Helper: resolve tenant id for a request (super admin may override via query)
function resolveTenantId(req) {
    if (req.user?.role === 'SUPER_ADMIN') {
        const q = req.query?.tenantId || req.body?.tenantId;
        return q || null;
    }
    return req.user?.tenantId ?? null;
}
async function loadUser(req) {
    if (!req.user)
        return null;
    return db_1.prisma.user.findUnique({ where: { id: req.user.id } });
}
