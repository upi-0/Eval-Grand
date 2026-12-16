import { Hono } from 'hono';
import { db } from '../db/client.js';
import { AdminPasswordResetSchema } from '../lib/schemas.js';
import { authMiddleware, requireRole, type AppEnv } from '../middleware/auth.js';
import {
  listAuthoritiesWithUsers,
  resetUserPasswordAsAdmin,
} from '../services/admin.service.js';

export const adminRoutes = new Hono<AppEnv>()
  .use('*', authMiddleware, requireRole('ADMIN'))
  .get('/authorities', async (c) => {
    const items = await listAuthoritiesWithUsers(db);
    return c.json({ items });
  })
  .patch('/users/:id/password', async (c) => {
    const user = c.get('user')!;
    const targetUserId = c.req.param('id');
    const body = await c.req.json();
    const parsed = AdminPasswordResetSchema.parse(body);

    const result = await resetUserPasswordAsAdmin(
      db,
      targetUserId,
      parsed.password,
      parsed.reason,
      { id: user.id, displayLabel: user.displayLabel },
    );

    return c.json({ status: 'password_reset', ...result });
  });
