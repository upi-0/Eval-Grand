import { desc, sql } from 'drizzle-orm';
import { check, index, jsonb, text, timestamp } from 'drizzle-orm/pg-core';
import { aiSchema } from './enums.js';

export const validatedPosts = aiSchema.table(
  'validated_posts',
  {
    url: text('url').primaryKey(),
    source: text('source').notNull(),
    status: text('status').notNull(),
    stage: text('stage').notNull(),
    thumbnailBob: text('thumbnail_bob'),
    reason: text('reason').notNull().default(''),
    scoresJson: jsonb('scores_json').notNull().default(sql`'{}'::jsonb`),
    payloadJson: jsonb('payload_json').notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_ai_validated_posts_status').on(table.status),
    index('idx_ai_validated_posts_stage_status').on(
      table.stage,
      table.status,
      desc(table.updatedAt),
    ),
    check(
      'chk_ai_validated_posts_stage',
      sql`${table.stage} IN ('first_validate', 'second_validate')`,
    ),
    check(
      'chk_ai_validated_posts_stage_status',
      sql`(${table.stage} = 'first_validate' AND ${table.status} IN ('matched', 'rejected')) OR (${table.stage} = 'second_validate' AND ${table.status} IN ('auto_publish', 'human_verifier', 'needs_more_evidence', 'reject'))`,
    ),
  ],
);
