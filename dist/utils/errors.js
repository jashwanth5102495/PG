"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConflictError = exports.NotFoundError = exports.ForbiddenError = exports.UnauthorizedError = exports.AppError = void 0;
class AppError extends Error {
    status;
    code;
    constructor(message, status = 400, code = 'BAD_REQUEST') {
        super(message);
        this.status = status;
        this.code = code;
    }
}
exports.AppError = AppError;
class UnauthorizedError extends AppError {
    constructor(msg = 'Unauthorized') { super(msg, 401, 'UNAUTHORIZED'); }
}
exports.UnauthorizedError = UnauthorizedError;
class ForbiddenError extends AppError {
    constructor(msg = 'Forbidden') { super(msg, 403, 'FORBIDDEN'); }
}
exports.ForbiddenError = ForbiddenError;
class NotFoundError extends AppError {
    constructor(msg = 'Not found') { super(msg, 404, 'NOT_FOUND'); }
}
exports.NotFoundError = NotFoundError;
class ConflictError extends AppError {
    constructor(msg = 'Conflict') { super(msg, 409, 'CONFLICT'); }
}
exports.ConflictError = ConflictError;
