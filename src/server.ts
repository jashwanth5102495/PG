import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import routes from './routes';
import { errorHandler } from './middleware/error';
import path from 'path';

const app = express();
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, crossOriginOpenerPolicy: false, contentSecurityPolicy: false }));
const corsOrigins = env.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: corsOrigins, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(morgan('dev'));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 1000 }));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/uploads', express.static(path.resolve(process.cwd(), env.uploadDir)));
app.use(routes);
app.use(errorHandler);

app.listen(env.port, () => {
  console.log(`PG Pro backend running on http://localhost:${env.port}`);
});