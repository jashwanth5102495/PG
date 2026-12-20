import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuid } from 'uuid';
import { authenticate, AuthRequest } from '../../middleware/auth';
import { created } from '../../utils/response';
import { AppError } from '../../utils/errors';
import { env } from '../../config/env';

const router = Router();
router.use(authenticate);

export const uploadRoot = path.resolve(process.cwd(), env.uploadDir);
fs.mkdirSync(uploadRoot, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadRoot),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `${uuid()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype?.startsWith('image/')) return cb(new AppError('Only image files are allowed', 400));
    cb(null, true);
  },
});

router.post('/', upload.single('file'), (req: AuthRequest, res, next) => {
  try {
    if (!req.file) throw new AppError('file is required', 400);
    const rel = `/uploads/${req.file.filename}`;
    created(res, { path: rel, filename: req.file.filename, mimeType: req.file.mimetype, size: req.file.size }, 'Uploaded');
  } catch (e) { next(e); }
});

export default router;
