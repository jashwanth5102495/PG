"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ok = ok;
exports.created = created;
exports.fail = fail;
function ok(res, data = null, message = 'OK') {
    res.status(200).json({ success: true, message, data });
}
function created(res, data = null, message = 'Created') {
    res.status(201).json({ success: true, message, data });
}
function fail(res, status, message, code) {
    res.status(status).json({ success: false, message, code });
}
