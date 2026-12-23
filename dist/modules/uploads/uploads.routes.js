"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uploadRoot = void 0;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const uuid_1 = require("uuid");
const auth_1 = require("../../middleware/auth");
const response_1 = require("../../utils/response");
const errors_1 = require("../../utils/errors");
const env_1 = require("../../config/env");
const storage_1 = require("../../lib/storage");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
const useMinio = !!(process.env.MINIO_PRIVATE_ENDPOINT || process.env.MINIO_PUBLIC_ENDPOINT || process.env.MINIO_ENDPOINT);
exports.uploadRoot = path_1.default.resolve(process.cwd(), env_1.env.uploadDir);
if (!useMinio)
    fs_1.default.mkdirSync(exports.uploadRoot, { recursive: true });
const storage = useMinio
    ? multer_1.default.memoryStorage()
    : multer_1.default.diskStorage({
        destination: (_req, _file, cb) => cb(null, exports.uploadRoot),
        filename: (_req, file, cb) => {
            const ext = path_1.default.extname(file.originalname || '').toLowerCase() || '.jpg';
            cb(null, `${(0, uuid_1.v4)()}${ext}`);
        },
    });
const upload = (0, multer_1.default)({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (!file.mimetype?.startsWith('image/'))
            return cb(new errors_1.AppError('Only image files are allowed', 400));
        cb(null, true);
    },
});
router.post('/', upload.single('file'), async (req, res, next) => {
    try {
        if (!req.file)
            throw new errors_1.AppError('file is required', 400);
        if (useMinio) {
            const { url } = await (0, storage_1.uploadBuffer)(req.file.buffer, req.file.originalname, req.file.mimetype);
            (0, response_1.created)(res, { path: url, filename: path_1.default.basename(url), mimeType: req.file.mimetype, size: req.file.size }, 'Uploaded');
        }
        else {
            const rel = `/uploads/${req.file.filename}`;
            (0, response_1.created)(res, { path: rel, filename: req.file.filename, mimeType: req.file.mimetype, size: req.file.size }, 'Uploaded');
        }
    }
    catch (e) {
        next(e);
    }
});
exports.default = router;
