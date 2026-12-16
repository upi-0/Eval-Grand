import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  auditLogs,
  authorities,
  sessions,
  users,
} from '../db/schema/index.js';
import { hashPassword } from '../lib/auth.js';
import { newUuidV7 } from '../lib/ids.js';
import { ServiceError } from './responseAudit.service.js';

export interface AdminActor {
  id: string;
  displayLabel: string;
}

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
