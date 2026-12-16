import crypto from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import { authorities, sessions, users } from '../db/schema/index.js';
import { sha256Hex } from '../lib/auth.js';

export type UserRole = 'OPD_RESPONDER' | 'VERIFIER' | 'ADMIN';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  displayLabel: string;
  authorityId: string | null;
  authoritySlug: string | null;
  authorityName: string | null;
  sessionId: string;
}

export type AppEnv = {
  Variables: {
    user?: AuthUser;
  };
};

export function extractSessionToken(c: Context): string | null {
  const authHeader = c.req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = getCookie(c, env.CORE_SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.trim()) {
    return cookieToken.trim();
  }
  return null;
}

export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = extractSessionToken(c);
  if (!token) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Sesi autentikasi tidak ditemukan' } },
      401,
    );
  }

  const tokenHash = sha256Hex(token);
  const now = new Date();

  const [row] = await db
    .select({
      sessionId: sessions.id,
      userId: users.id,
      email: users.email,
      role: users.role,
      displayLabel: users.displayLabel,
      authorityId: users.authorityId,
      isActive: users.isActive,
      authoritySlug: authorities.slug,
      authorityName: authorities.name,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(authorities, eq(authorities.id, users.authorityId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row || !row.isActive) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Sesi tidak valid atau telah berakhir' } },
      401,
    );
  }

  c.set('user', {
    id: row.userId,
    email: row.email,
    role: row.role,
    displayLabel: row.displayLabel,
    authorityId: row.authorityId,
    authoritySlug: row.authoritySlug ?? null,
    authorityName: row.authorityName ?? null,
    sessionId: row.sessionId,
  });

  await next();
};

export function requireRole(...roles: UserRole[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) {
      return c.json(
        { error: { code: 'UNAUTHORIZED', message: 'Autentikasi diperlukan' } },
        401,
      );
    }
    if (!roles.includes(user.role)) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: 'Anda tidak memiliki izin untuk aksi ini' } },
        403,
      );
    }
    await next();
  };
}

export const internalAuthMiddleware: MiddlewareHandler = async (c, next) => {
  const provided = c.req.header('x-internal-api-key') ?? '';
  const expected = env.CORE_INTERNAL_API_KEY;

  const providedBuf = Buffer.from(provided, 'utf-8');
  const expectedBuf = Buffer.from(expected, 'utf-8');

  const isValid =
    providedBuf.length === expectedBuf.length &&
    providedBuf.length > 0 &&
    crypto.timingSafeEqual(providedBuf, expectedBuf);

  if (!isValid) {
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid internal API key' } },
      401,
    );
  }

  await next();
};
