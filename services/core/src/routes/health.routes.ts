import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../db/client.js';

export const healthRoutes = new Hono().get('/health', async (c) => {
  try {
    await db.execute(sql`SELECT 1`);
    return c.json({
      status: 'ok',
      service: 'core-api',
      db: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[health] DB ping failed:', err);
    return c.json(
      {
        status: 'degraded',
        service: 'core-api',
        db: 'disconnected',
        timestamp: new Date().toISOString(),
      },
      503,
    );
  }
});
