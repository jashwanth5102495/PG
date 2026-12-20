import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../config/db';
import { UnauthorizedError, ForbiddenError } from '../utils/errors';

export interface AuthRequest extends Request {
  user?: { id: string; email: string; role: string; tenantId: string | null };
}

export function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(new UnauthorizedError());
  const token = header.slice(7);
  try {
    const payload = jwt.verify(token, env.accessSecret) as any;
    req.user = { id: payload.id, email: payload.email, role: payload.role, tenantId: payload.tenantId ?? null };
    next();
  } catch {
    next(new UnauthorizedError('Invalid or expired token'));
  }
}

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) return next(new UnauthorizedError());
    if (!roles.includes(req.user.role)) return next(new ForbiddenError());
    next();
  };
}

export function requireTenant(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role === 'SUPER_ADMIN') return next();
  if (!req.user?.tenantId) return next(new ForbiddenError('No tenant workspace'));
  next();
}

// Helper: resolve tenant id for a request (super admin may override via query)
export function resolveTenantId(req: AuthRequest): string | null {
  if (req.user?.role === 'SUPER_ADMIN') {
    const q = (req.query?.tenantId as string) || (req.body?.tenantId as string);
    return q || null;
  }
  return req.user?.tenantId ?? null;
}

export async function loadUser(req: AuthRequest) {
  if (!req.user) return null;
  return prisma.user.findUnique({ where: { id: req.user.id } });
}