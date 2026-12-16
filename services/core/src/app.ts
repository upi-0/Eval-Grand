import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { env } from './config/env.js';
import { errorHandler } from './middleware/error.js';
import { adminRoutes } from './routes/admin.routes.js';
import { authRoutes } from './routes/auth.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { internalAiRoutes } from './routes/internalAi.routes.js';
import { mediaRoutes } from './routes/media.routes.js';
import { opdRoutes } from './routes/opd.routes.js';
import { publicRoutes } from './routes/public.routes.js';
import { verifierRoutes } from './routes/verifier.routes.js';

const allowedOrigins = env.CORE_CORS_ORIGIN.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const baseApp = new Hono();

baseApp.onError(errorHandler);

baseApp.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return allowedOrigins[0] ?? '*';
      if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return origin;
      }
      return '';
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Internal-API-Key'],
  }),
);

export const routes = baseApp
  .route('/', healthRoutes)
  .route('/api/v1/auth', authRoutes)
  .route('/api/v1/opd', opdRoutes)
  .route('/api/v1/verifier', verifierRoutes)
  .route('/api/v1/admin', adminRoutes)
  .route('/api/v1/internal/ai', internalAiRoutes)
  .route('/api/v1/media', mediaRoutes)
  .route('/api/v1', publicRoutes);

export const app = routes;
export type AppType = typeof routes;
