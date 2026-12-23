import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuid } from 'uuid';
import { authenticate, AuthRequest } from '../../middleware/auth';
import { created } from '../../utils/response';
import { AppError } from '../../utils/errors';
import { env } from '../../config/env';
import { uploadBuffer } from '../../lib/storage';

const router = Router();
router.use(authenticate);

const useMinio = !!(process.env.MINIO_PRIVATE_ENDPOINT || process.env.MINIO_PUBLIC_ENDPOINT || process.env.MINIO_ENDPOINT);

export const uploadRoot = path.resolve(process.cwd(), env.uploadDir);
if (!useMinio) fs.mkdirSync(uploadRoot, { recursive: true });

const storage = useMinio
  ? multer.memoryStorage()
  : multer.diskStorage({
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

router.post('/', upload.single('file'), async (req: AuthRequest, res, next) => {
  try {
    if (!req.file) throw new AppError('file is required', 400);
    if (useMinio) {
      const { url } = await uploadBuffer(req.file.buffer, req.file.originalname, req.file.mimetype);
      created(res, { path: url, filename: path.basename(url), mimeType: req.file.mimetype, size: req.file.size }, 'Uploaded');
    } else {
      const rel = `/uploads/${req.file.filename}`;
      created(res, { path: rel, filename: req.file.filename, mimeType: req.file.mimetype, size: req.file.size }, 'Uploaded');
    }
  } catch (e) { next(e); }
});

export default router;
