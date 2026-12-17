import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import type { Database } from '../db/client.js';
import {
  auditLogs,
  authorities,
  sessions,
  users,
} from '../db/schema/index.js';
import { hashPassword } from '../lib/auth.js';
import { newUuidV7 } from '../lib/ids.js';
import { publishJson } from '../lib/rmq.js';
import type { AdminCrawlerTriggerInput } from '../lib/schemas.js';
import { ServiceError } from './responseAudit.service.js';

export interface AdminActor {
  id: string;
  displayLabel: string;
}

export interface AdminCrawlerTriggerItem {
  id: string;
  target: string;
  tags: string[];
  exchange: string;
  routing_key: string;
  note: string;
  triggered_by: string;
  triggered_at: string;
}

export type PublishJsonFn = (
  exchange: string,
  routingKey: string,
  payload: unknown,
) => Promise<void>;

export async function listAuthoritiesWithUsers(db: Database) {
  const rows = await db
    .select({
      authorityId: authorities.id,
      authoritySlug: authorities.slug,
      authorityName: authorities.name,
      authorityType: authorities.authorityType,
      isActive: authorities.isActive,
      createdAt: authorities.createdAt,
      userId: users.id,
      userEmail: users.email,
      userDisplayLabel: users.displayLabel,
      userRole: users.role,
      userIsActive: users.isActive,
      userLastLoginAt: users.lastLoginAt,
    })
    .from(authorities)
    .leftJoin(
      users,
      and(eq(users.authorityId, authorities.id), eq(users.role, 'OPD_RESPONDER')),
    )
    .orderBy(asc(authorities.name));

  const grouped = new Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      authority_type: string;
      is_active: boolean;
      created_at: Date;
      responders: Array<{
        id: string;
        email: string;
        display_label: string;
        role: string;
        is_active: boolean;
        last_login_at: Date | null;
      }>;
    }
  >();

  for (const row of rows) {
    let entry = grouped.get(row.authorityId);
    if (!entry) {
      entry = {
        id: row.authorityId,
        slug: row.authoritySlug,
        name: row.authorityName,
        authority_type: row.authorityType,
        is_active: row.isActive,
        created_at: row.createdAt,
        responders: [],
      };
      grouped.set(row.authorityId, entry);
    }
    if (row.userId && row.userEmail && row.userDisplayLabel && row.userRole) {
      entry.responders.push({
        id: row.userId,
        email: row.userEmail,
        display_label: row.userDisplayLabel,
        role: row.userRole,
        is_active: row.userIsActive ?? true,
        last_login_at: row.userLastLoginAt ?? null,
      });
    }
  }

  return Array.from(grouped.values());
}

export async function resetUserPasswordAsAdmin(
  db: Database,
  targetUserId: string,
  newPlainPassword: string,
  reason: string,
  admin: AdminActor,
) {
  const newPasswordHash = await hashPassword(newPlainPassword);

  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        authorityId: users.authorityId,
      })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!target) {
      throw new ServiceError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
    }

    // 1. Update password hash
    await tx
      .update(users)
      .set({
        passwordHash: newPasswordHash,
        updatedAt: sql`NOW()`,
      })
      .where(eq(users.id, target.id));

    // 2. Revoke all active sessions for the target user
    const revoked = await tx
      .update(sessions)
      .set({
        revokedAt: sql`NOW()`,
      })
      .where(and(eq(sessions.userId, target.id), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });

    // 3. Record internal-only audit log entry (never stores plaintext password)
    await tx.insert(auditLogs).values({
      id: newUuidV7(),
      actorRole: 'ADMIN',
      actorUserId: admin.id,
      actorLabel: admin.displayLabel,
      action: 'USER_PASSWORD_RESET',
      reportId: null,
      regencyId: null,
      reason,
      metadataJsonb: {
        target_user_id: target.id,
        authority_id: target.authorityId,
        revoked_session_count: revoked.length,
      },
      internalOnly: true,
    });

    return {
      user_id: target.id,
      email: target.email,
      revoked_sessions: revoked.length,
    };
  });
}

function toIsoTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function parseCrawlerMetadata(raw: unknown): {
  target: string;
  tags: string[];
  exchange: string;
  routing_key: string;
} {
  const meta =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const target =
    typeof meta.target === 'string' && meta.target.length > 0
      ? meta.target
      : 'instagram.com';
  const tags = Array.isArray(meta.tags)
    ? meta.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
  const exchange =
    typeof meta.exchange === 'string' && meta.exchange.length > 0
      ? meta.exchange
      : env.CRAWLER_RMQ_EXCHANGE;
  const routingKey =
    typeof meta.routing_key === 'string' && meta.routing_key.length > 0
      ? meta.routing_key
      : env.CRAWLER_RMQ_GATHER_ROUTING_KEY;

  return {
    target,
    tags,
    exchange,
    routing_key: routingKey,
  };
}

export async function triggerCrawlerGather(
  db: Database,
  input: AdminCrawlerTriggerInput,
  admin: AdminActor,
  publishFn: PublishJsonFn = publishJson,
): Promise<AdminCrawlerTriggerItem> {
  const exchange = env.CRAWLER_RMQ_EXCHANGE;
  const routingKey = env.CRAWLER_RMQ_GATHER_ROUTING_KEY;
  const payload = {
    tags: input.tags,
    target: input.target,
  };

  try {
    await publishFn(exchange, routingKey, payload);
  } catch (err) {
    throw new ServiceError(
      503,
      'CRAWLER_QUEUE_UNAVAILABLE',
      'Antrean RabbitMQ crawler tidak tersedia saat ini. Pastikan layanan broker aktif.',
      {
        exchange,
        routing_key: routingKey,
        cause: err instanceof Error ? err.message : String(err),
      },
    );
  }

  const auditId = newUuidV7();
  const [inserted] = await db
    .insert(auditLogs)
    .values({
      id: auditId,
      actorRole: 'ADMIN',
      actorUserId: admin.id,
      actorLabel: admin.displayLabel,
      action: 'CRAWLER_TRIGGERED',
      reportId: null,
      regencyId: null,
      reason: input.note,
      metadataJsonb: {
        target: input.target,
        tags: input.tags,
        exchange,
        routing_key: routingKey,
      },
      internalOnly: true,
    })
    .returning({
      id: auditLogs.id,
      occurredAt: auditLogs.occurredAt,
    });

  return {
    id: inserted?.id ?? auditId,
    target: input.target,
    tags: input.tags,
    exchange,
    routing_key: routingKey,
    note: input.note,
    triggered_by: admin.displayLabel,
    triggered_at: inserted?.occurredAt
      ? toIsoTimestamp(inserted.occurredAt)
      : new Date().toISOString(),
  };
}

export async function listCrawlerTriggers(
  db: Database,
  limit = 25,
): Promise<AdminCrawlerTriggerItem[]> {
  const safeLimit = Number.isFinite(limit)
    ? Math.min(Math.max(Math.trunc(limit), 1), 100)
    : 25;

  const rows = await db
    .select({
      id: auditLogs.id,
      occurredAt: auditLogs.occurredAt,
      actorLabel: auditLogs.actorLabel,
      reason: auditLogs.reason,
      metadataJsonb: auditLogs.metadataJsonb,
    })
    .from(auditLogs)
    .where(eq(auditLogs.action, 'CRAWLER_TRIGGERED'))
    .orderBy(desc(auditLogs.occurredAt))
    .limit(safeLimit);

  return rows.map((row) => {
    const meta = parseCrawlerMetadata(row.metadataJsonb);
    return {
      id: row.id,
      target: meta.target,
      tags: meta.tags,
      exchange: meta.exchange,
      routing_key: meta.routing_key,
      note: row.reason,
      triggered_by: row.actorLabel,
      triggered_at: toIsoTimestamp(row.occurredAt),
    };
  });
}
