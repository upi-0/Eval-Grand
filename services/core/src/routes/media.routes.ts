import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { env } from '../config/env.js';

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};

export const mediaRoutes = new Hono().get('/*', async (c) => {
  const wildcard = c.req.path.replace(/^\/api\/v1\/media\//, '');
  const relative = wildcard.startsWith('local/')
    ? wildcard.slice('local/'.length)
    : wildcard;

  if (!relative || relative.includes('..') || path.isAbsolute(relative)) {
    return c.json(
      { error: { code: 'INVALID_MEDIA_PATH', message: 'Path media tidak valid' } },
      400,
    );
  }

  const uploadRoot = path.resolve(env.RESOLVED_UPLOAD_DIR);
  const fullPath = path.resolve(uploadRoot, relative);
  if (!fullPath.startsWith(uploadRoot + path.sep)) {
    return c.json(
      { error: { code: 'INVALID_MEDIA_PATH', message: 'Path media tidak valid' } },
      400,
    );
  }

  try {
    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = EXT_TO_MIME[ext] ?? 'application/octet-stream';
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch {
    return c.json(
      { error: { code: 'MEDIA_NOT_FOUND', message: 'File media tidak ditemukan' } },
      404,
    );
  }
});
