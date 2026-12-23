"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const env_1 = require("./config/env");
const db_1 = require("./config/db");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const routes_1 = __importDefault(require("./routes"));
const error_1 = require("./middleware/error");
const path_1 = __importDefault(require("path"));
const app = (0, express_1.default)();
app.use((0, helmet_1.default)({ crossOriginResourcePolicy: { policy: 'cross-origin' }, crossOriginOpenerPolicy: false, contentSecurityPolicy: false }));
const corsOrigins = env_1.env.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
app.use((0, cors_1.default)({ origin: corsOrigins, credentials: true }));
app.use(express_1.default.json({ limit: '10mb' }));
app.use((0, morgan_1.default)('dev'));
app.use((0, express_rate_limit_1.default)({ windowMs: 15 * 60 * 1000, max: 1000 }));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/uploads', express_1.default.static(path_1.default.resolve(process.cwd(), env_1.env.uploadDir)));
app.use(routes_1.default);
app.use(error_1.errorHandler);
const SUPER_ADMIN_EMAIL = 'newadmin@pg.com';
const SUPER_ADMIN_PASSWORD = 'newadmin123';
async function ensureSuperAdmin() {
    try {
        const existing = await db_1.prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
        if (existing) {
            const isOldDefault = existing.email === 'admin' || existing.email === 'admin@example.com' || existing.username === 'admin';
            if (isOldDefault && existing.email !== SUPER_ADMIN_EMAIL) {
                const passwordHash = await bcryptjs_1.default.hash(SUPER_ADMIN_PASSWORD, 10);
                await db_1.prisma.user.update({
                    where: { id: existing.id },
                    data: { email: SUPER_ADMIN_EMAIL, username: SUPER_ADMIN_EMAIL, passwordHash, passwordPlain: SUPER_ADMIN_PASSWORD },
                });
                console.log(`Updated super admin: ${SUPER_ADMIN_EMAIL}`);
            }
            return;
        }
        const passwordHash = await bcryptjs_1.default.hash(SUPER_ADMIN_PASSWORD, 10);
        await db_1.prisma.user.create({
            data: { email: SUPER_ADMIN_EMAIL, username: SUPER_ADMIN_EMAIL, mobileNumber: '9000000000', passwordHash, passwordPlain: SUPER_ADMIN_PASSWORD, role: 'SUPER_ADMIN' },
        });
        console.log(`Created super admin: ${SUPER_ADMIN_EMAIL}`);
    }
    catch (e) {
        console.error('ensureSuperAdmin failed:', e);
    }
}
ensureSuperAdmin().finally(() => {
    app.listen(env_1.env.port, () => {
        console.log(`PG Pro backend running on http://localhost:${env_1.env.port}`);
    });
});
