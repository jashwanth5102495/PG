"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorHandler = errorHandler;
function errorHandler(err, req, res, next) {
    const status = err?.status || 500;
    const code = err?.code || 'INTERNAL_ERROR';
    const message = err?.message || 'Internal server error';
    if (status >= 500)
        console.error(err);
    res.status(status).json({ success: false, message, code });
}
