import { desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { auditLogs, validatedPosts } from '../db/schema/index.js';
import { newUuidV7 } from '../lib/ids.js';
import type {
  InternalFirstValidatePut,
  InternalSecondValidatePatch,
} from '../lib/schemas.js';

export function serializeValidatedPost(row: typeof validatedPosts.$inferSelect) {
  return {
    url: row.url,
    source: row.source,
    status: row.status,
    stage: row.stage,
    thumbnail_bob: row.thumbnailBob,
    reason: row.reason,
    scores: row.scoresJson,
    payload: row.payloadJson,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export async function getValidatedPostByUrl(db: Database, url: string) {
  const [row] = await db
    .select()
    .from(validatedPosts)
    .where(eq(validatedPosts.url, url))
    .limit(1);
  return row ? serializeValidatedPost(row) : null;
}

export async function listValidatedPostsByStatus(
  db: Database,
  status?: string,
  limit = 100,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 500);
  const rows = status
    ? await db
        .select()
        .from(validatedPosts)
        .where(eq(validatedPosts.status, status))
        .orderBy(desc(validatedPosts.updatedAt))
        .limit(safeLimit)
    : await db
        .select()
        .from(validatedPosts)
        .orderBy(desc(validatedPosts.updatedAt))
        .limit(safeLimit);

  return rows.map(serializeValidatedPost);
}

export async function deleteValidatedPostByUrl(db: Database, url: string) {
  const deleted = await db
    .delete(validatedPosts)
    .where(eq(validatedPosts.url, url))
    .returning({ url: validatedPosts.url });
  return deleted.length > 0;
}

export async function upsertFirstValidate(
  db: Database,
  input: InternalFirstValidatePut,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(validatedPosts)
      .values({
        url: input.url,
        source: input.source,
        status: input.status,
        stage: 'first_validate',
        thumbnailBob: input.thumbnail_bob ?? null,
        reason: input.reason ?? '',
        scoresJson: input.scores ?? {},
        payloadJson: input.payload ?? {},
      })
      .onConflictDoUpdate({
        target: validatedPosts.url,
        set: {
          source: sql`EXCLUDED.source`,
          status: sql`EXCLUDED.status`,
          stage: sql`'first_validate'`,
          thumbnailBob: sql`EXCLUDED.thumbnail_bob`,
          reason: sql`EXCLUDED.reason`,
          scoresJson: sql`EXCLUDED.scores_json`,
          payloadJson: sql`EXCLUDED.payload_json`,
          updatedAt: sql`NOW()`,
        },
      })
      .returning();

    const complaintCategory =
      input.complaint_category ??
      (typeof input.scores?.complaint_category === 'string'
        ? input.scores.complaint_category
        : null);

    // Append PII-stripped 2A screening audit log (ZERO raw url/payload/uploader/caption/comments)
    await tx.insert(auditLogs).values({
      id: newUuidV7(),
      actorRole: 'SYSTEM_GATE',
      actorLabel: 'AI 2A First Validate',
      action:
        input.status === 'matched'
          ? 'AI_FIRST_VALIDATE_MATCHED'
          : 'AI_FIRST_VALIDATE_REJECTED',
      reportId: null,
      regencyId: null,
      reason:
        input.reason?.trim() ||
        (input.status === 'matched'
          ? 'Lolos penyaringan awal 2A First Validate'
          : 'Ditolak pada penyaringan awal 2A First Validate'),
      metadataJsonb: {
        stage: 'first_validate',
        status: input.status,
        source: input.source,
        complaint_category: complaintCategory,
      },
      internalOnly: false,
    });

    return row ? serializeValidatedPost(row) : null;
  });
}

export async function upsertSecondValidate(
  db: Database,
  input: InternalSecondValidatePatch,
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(validatedPosts)
      .where(eq(validatedPosts.url, input.url))
      .limit(1);

    const existingScores =
      existing &&
      typeof existing.scoresJson === 'object' &&
      existing.scoresJson !== null &&
      !Array.isArray(existing.scoresJson)
        ? (existing.scoresJson as Record<string, unknown>)
        : {};

    const mergedScores = {
      ...existingScores,
      second_validate: input.scores_or_result ?? {},
    };

    const nextSource = input.source ?? existing?.source ?? 'unknown';
    const nextThumbnailBob =
      input.thumbnail_bob !== undefined
        ? input.thumbnail_bob
        : (existing?.thumbnailBob ?? null);
    const nextReason =
      input.reason !== undefined && input.reason !== null
        ? input.reason
        : (existing?.reason ?? '');
    const nextPayload =
      input.payload !== undefined && input.payload !== null
        ? input.payload
        : (existing?.payloadJson ?? {});

    const [row] = await tx
      .insert(validatedPosts)
      .values({
        url: input.url,
        source: nextSource,
        status: input.status,
        stage: 'second_validate',
        thumbnailBob: nextThumbnailBob,
        reason: nextReason,
        scoresJson: mergedScores,
        payloadJson: nextPayload,
      })
      .onConflictDoUpdate({
        target: validatedPosts.url,
        set: {
          source: nextSource,
          status: input.status,
          stage: 'second_validate',
          thumbnailBob: nextThumbnailBob,
          reason: nextReason,
          scoresJson: mergedScores,
          payloadJson: nextPayload,
          updatedAt: sql`NOW()`,
        },
      })
      .returning();

    return row ? serializeValidatedPost(row) : null;
  });
}
