import { Hono } from 'hono';
import { db } from '../db/client.js';
import {
  InternalFirstValidatePutSchema,
  InternalSecondValidatePatchSchema,
} from '../lib/schemas.js';
import { internalAuthMiddleware } from '../middleware/auth.js';
import {
  deleteValidatedPostByUrl,
  getValidatedPostByUrl,
  listValidatedPostsByStatus,
  upsertFirstValidate,
  upsertSecondValidate,
} from '../services/aiStorage.service.js';

export const internalAiRoutes = new Hono()
  .use('*', internalAuthMiddleware)
  .get('/validated-posts', async (c) => {
    const status = c.req.query('status') || undefined;
    const limitParam = c.req.query('limit');
    const limit = limitParam ? Number.parseInt(limitParam, 10) : 100;
    const items = await listValidatedPostsByStatus(
      db,
      status,
      Number.isFinite(limit) ? limit : 100,
    );
    return c.json({ items, total: items.length });
  })
  .get('/validated-posts/by-url', async (c) => {
    const url = c.req.query('url');
    if (!url) {
      return c.json(
        { error: { code: 'MISSING_URL', message: 'Query parameter url is required' } },
        400,
      );
    }
    const item = await getValidatedPostByUrl(db, url);
    if (!item) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Validated post not found' } },
        404,
      );
    }
    return c.json({ item });
  })
  .put('/validated-posts/first-validate', async (c) => {
    const body = await c.req.json();
    const parsed = InternalFirstValidatePutSchema.parse(body);
    const item = await upsertFirstValidate(db, parsed);
    return c.json({ item });
  })
  .patch('/validated-posts/second-validate', async (c) => {
    const body = await c.req.json();
    const parsed = InternalSecondValidatePatchSchema.parse(body);
    const item = await upsertSecondValidate(db, parsed);
    return c.json({ item });
  })
  .delete('/validated-posts/by-url', async (c) => {
    const url = c.req.query('url');
    if (!url) {
      return c.json(
        { error: { code: 'MISSING_URL', message: 'Query parameter url is required' } },
        400,
      );
    }
    const deleted = await deleteValidatedPostByUrl(db, url);
    if (!deleted) {
      return c.json(
        { error: { code: 'NOT_FOUND', message: 'Validated post not found' } },
        404,
      );
    }
    return c.json({ status: 'deleted', url });
  });
