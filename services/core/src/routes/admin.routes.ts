import { Hono } from 'hono';
import { db } from '../db/client.js';
import {
  AdminCrawlerTriggerSchema,
  AdminPasswordResetSchema,
} from '../lib/schemas.js';
import { authMiddleware, requireRole, type AppEnv } from '../middleware/auth.js';
import {
  listAuthoritiesWithUsers,
  listCrawlerTriggers,
  resetUserPasswordAsAdmin,
  triggerCrawlerGather,
} from '../services/admin.service.js';
import { listFullAuditLogs } from '../services/auditLog.service.js';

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
  })
  .post('/crawler/trigger', async (c) => {
    const user = c.get('user')!;
    const body = await c.req.json();
    const parsed = AdminCrawlerTriggerSchema.parse(body);

    const trigger = await triggerCrawlerGather(db, parsed, {
      id: user.id,
      displayLabel: user.displayLabel,
    });

    return c.json({ status: 'queued', trigger }, 202);
  })
  .get('/crawler/history', async (c) => {
    const rawLimit = Number(c.req.query('limit') ?? 25);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100)
      : 25;

    const items = await listCrawlerTriggers(db, limit);
    return c.json({ items });
  })
  .get('/audit-log', async (c) => {
    const result = await listFullAuditLogs(db, {
      since: c.req.query('since'),
      afterId: c.req.query('after_id'),
      limit: c.req.query('limit'),
    });
    return c.json(result);
  });
