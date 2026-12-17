import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createRequestHandler } from 'react-router';

const PORT = Number.parseInt(process.env.PORT || '5173', 10);
const CORE_API_INTERNAL_URL = (
  process.env.CORE_API_INTERNAL_URL || 'http://localhost:3000'
).replace(/\/+$/, '');
const NODE_ENV = process.env.NODE_ENV || 'production';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

async function proxyToCoreApi(request) {
  const incomingUrl = new URL(request.url);
  const targetUrl = `${CORE_API_INTERNAL_URL}${incomingUrl.pathname}${incomingUrl.search}`;

  const forwardHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      forwardHeaders.append(key, value);
    }
  }
  forwardHeaders.set('x-forwarded-host', incomingUrl.host);
  forwardHeaders.set('x-forwarded-proto', incomingUrl.protocol.replace(':', ''));

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const init = {
    method: request.method,
    headers: forwardHeaders,
    redirect: 'manual',
    ...(hasBody ? { body: request.body, duplex: 'half' } : {}),
  };

  let upstream;
  try {
    upstream = await fetch(targetUrl, init);
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: {
          code: 'UPSTREAM_UNAVAILABLE',
          message: 'Layanan Core API tidak dapat dijangkau.',
        },
      }),
      {
        status: 502,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      },
    );
  }

  const responseHeaders = new Headers();
  for (const [key, value] of upstream.headers.entries()) {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || HOP_BY_HOP_HEADERS.has(lower)) continue;
    responseHeaders.append(key, value);
  }

  if (typeof upstream.headers.getSetCookie === 'function') {
    for (const cookie of upstream.headers.getSetCookie()) {
      responseHeaders.append('set-cookie', cookie);
    }
  } else {
    const rawSetCookie = upstream.headers.get('set-cookie');
    if (rawSetCookie) {
      responseHeaders.append('set-cookie', rawSetCookie);
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

const build = await import('./build/server/index.js');
const ssrHandler = createRequestHandler(build, NODE_ENV);

const app = new Hono();

// Reverse-proxy /api/* and /health to services/core (preserves cookies & multipart uploads)
app.all('/api/*', (c) => proxyToCoreApi(c.req.raw));
app.all('/health', (c) => proxyToCoreApi(c.req.raw));

// Serve fingerprinted client build assets with immutable caching
app.use(
  '/assets/*',
  async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.res.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
  serveStatic({ root: './build/client' }),
);

// Serve static public files (brand logos, favicon, etc.)
app.use('*', serveStatic({ root: './build/client' }));

// Delegate all remaining requests to React Router v7 SSR
app.all('*', (c) => ssrHandler(c.req.raw));

serve(
  {
    fetch: app.fetch,
    port: PORT,
    hostname: '0.0.0.0',
  },
  (info) => {
    console.log(
      `[@eval-grand/web] SSR server listening on http://0.0.0.0:${info.port} (proxy -> ${CORE_API_INTERNAL_URL})`,
    );
  },
);
