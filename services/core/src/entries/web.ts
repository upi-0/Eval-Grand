import { serve } from '@hono/node-server';
import { app } from '../app.js';
import { env } from '../config/env.js';
import { closeDb } from '../db/client.js';
import { closeRmq } from '../lib/rmq.js';

const server = serve(
  {
    fetch: app.fetch,
    hostname: '0.0.0.0',
    port: env.CORE_PORT,
  },
  (info) => {
    console.log(
      `[core-api] Listening on http://${info.address}:${info.port} (env=${env.NODE_ENV})`,
    );
  },
);

async function shutdown(signal: string) {
  console.log(`[core-api] Received ${signal}, shutting down gracefully...`);
  server.close();
  await Promise.allSettled([closeRmq(), closeDb()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
