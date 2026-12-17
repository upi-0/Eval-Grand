import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import { authorities, sessions, users } from '../db/schema/index.js';
import { generateSessionToken, sha256Hex, verifyPassword } from '../lib/auth.js';
import { newUuidV7 } from '../lib/ids.js';
import { LoginRequestSchema } from '../lib/schemas.js';
import { authMiddleware, type AppEnv } from '../middleware/auth.js';

export const authRoutes = new Hono<AppEnv>()
  .post('/login', async (c) => {
    const body = await c.req.json();
    const { email, password } = LoginRequestSchema.parse(body);
    const normalizedEmail = email.trim().toLowerCase();

    const [row] = await db
      .select({
        id: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
        role: users.role,
        displayLabel: users.displayLabel,
        authorityId: users.authorityId,
        isActive: users.isActive,
        authoritySlug: authorities.slug,
        authorityName: authorities.name,
      })
      .from(users)
      .leftJoin(authorities, eq(authorities.id, users.authorityId))
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!row || !row.isActive) {
      return c.json(
        { error: { code: 'INVALID_CREDENTIALS', message: 'Email atau password salah' } },
        401,
      );
    }

    const ok = await verifyPassword(password, row.passwordHash);
    if (!ok) {
      return c.json(
        { error: { code: 'INVALID_CREDENTIALS', message: 'Email atau password salah' } },
        401,
      );
    }

    const token = generateSessionToken();
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(
      Date.now() + env.CORE_SESSION_TTL_HOURS * 3600 * 1000,
    );

    await db.insert(sessions).values({
      id: newUuidV7(),
      userId: row.id,
      tokenHash,
      userAgent: c.req.header('user-agent') ?? null,
      ipAddress: null,
      expiresAt,
    });

    await db
      .update(users)
      .set({ lastLoginAt: sql`NOW()`, updatedAt: sql`NOW()` })
      .where(eq(users.id, row.id));

    setCookie(c, env.CORE_SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: env.CORE_COOKIE_SECURE,
      path: '/',
      expires: expiresAt,
    });

    return c.json({
      token,
      expires_at: expiresAt.toISOString(),
      user: {
        id: row.id,
        email: row.email,
        role: row.role,
        display_label: row.displayLabel,
        authority_id: row.authorityId,
        authority_slug: row.authoritySlug ?? null,
        authority_name: row.authorityName ?? null,
      },
    });
  })
  .post('/logout', authMiddleware, async (c) => {
    const user = c.get('user')!;
    await db
      .update(sessions)
      .set({ revokedAt: sql`NOW()` })
      .where(eq(sessions.id, user.sessionId));

    deleteCookie(c, env.CORE_SESSION_COOKIE_NAME, { path: '/' });
    return c.json({ status: 'logged_out' });
  })
  .get('/me', authMiddleware, async (c) => {
    const user = c.get('user')!;
    return c.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        display_label: user.displayLabel,
        authority_id: user.authorityId,
        authority_slug: user.authoritySlug,
        authority_name: user.authorityName,
      },
    });
  });
