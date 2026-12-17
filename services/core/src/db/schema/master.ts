import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { coreSchema, regencyTypeEnum } from './enums.js';

export const provinces = coreSchema.table(
  'provinces',
  {
    id: uuid('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_provinces_slug_nonempty', sql`char_length(trim(${table.slug})) > 0`),
    check('chk_provinces_name_nonempty', sql`char_length(trim(${table.name})) > 0`),
  ],
);

export const regencies = coreSchema.table(
  'regencies',
  {
    id: uuid('id').primaryKey(),
    provinceId: uuid('province_id').references(() => provinces.id, {
      onDelete: 'set null',
    }),
    regencyType: regencyTypeEnum('regency_type').notNull(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    isPilot: boolean('is_pilot').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_regencies_province_id').on(table.provinceId),
    check('chk_regencies_slug_nonempty', sql`char_length(trim(${table.slug})) > 0`),
    check('chk_regencies_name_nonempty', sql`char_length(trim(${table.name})) > 0`),
  ],
);

export const kecamatans = coreSchema.table(
  'kecamatans',
  {
    id: uuid('id').primaryKey(),
    regencyId: uuid('regency_id')
      .notNull()
      .references(() => regencies.id, { onDelete: 'restrict' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_kecamatans_regency_slug').on(table.regencyId, table.slug),
    index('idx_kecamatans_regency_id').on(table.regencyId),
    check('chk_kecamatans_slug_nonempty', sql`char_length(trim(${table.slug})) > 0`),
    check(
      'chk_kecamatans_reserved_subpaths',
      sql`${table.slug} NOT IN ('needs-evidence', 'scorecard', 'audit-log')`,
    ),
  ],
);

export const authorities = coreSchema.table(
  'authorities',
  {
    id: uuid('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    authorityType: text('authority_type').notNull().default('opd'),
    escalationContact: text('escalation_contact'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_authorities_slug_nonempty', sql`char_length(trim(${table.slug})) > 0`),
    check(
      'chk_authorities_type',
      sql`${table.authorityType} IN ('opd', 'aph', 'vertical_agency', 'other')`,
    ),
  ],
);

export const authorityRegencies = coreSchema.table(
  'authority_regencies',
  {
    authorityId: uuid('authority_id')
      .notNull()
      .references(() => authorities.id, { onDelete: 'cascade' }),
    regencyId: uuid('regency_id')
      .notNull()
      .references(() => regencies.id, { onDelete: 'cascade' }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.authorityId, table.regencyId] }),
    index('idx_authority_regencies_regency_id').on(table.regencyId),
  ],
);
