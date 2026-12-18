import { and, desc, eq, gte, ne, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { auditLogs, regencies, reports } from '../db/schema/index.js';
import { formatRegencyDisplayName } from '../lib/slugs.js';
import { ServiceError } from './responseAudit.service.js';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export interface FullAuditLogQuery {
  since?: string;
  afterId?: string;
  limit?: string | number;
}

export async function listFullAuditLogs(db: Database, query: FullAuditLogQuery) {
  const limitParam =
    typeof query.limit === 'number'
      ? query.limit
      : Number.parseInt(query.limit ?? '100', 10);
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.trunc(limitParam), 1), 300)
    : 100;

  const conditions: SQL[] = [];
  if (query.since) {
    const sinceDate = new Date(query.since);
    if (Number.isNaN(sinceDate.getTime())) {
      throw new ServiceError(400, 'INVALID_QUERY', 'Parameter since tidak valid');
    }
    conditions.push(gte(auditLogs.occurredAt, sinceDate));
  }
  if (query.afterId) {
    if (!isUuid(query.afterId)) {
      throw new ServiceError(400, 'INVALID_QUERY', 'Parameter after_id tidak valid');
    }
    conditions.push(ne(auditLogs.id, query.afterId));
  }

  const rows = await db
    .select({
      log: auditLogs,
      reportPublicId: reports.publicId,
      regencySlug: regencies.slug,
      regencyName: regencies.name,
      regencyType: regencies.regencyType,
    })
    .from(auditLogs)
    .leftJoin(reports, eq(reports.id, auditLogs.reportId))
    .leftJoin(regencies, eq(regencies.id, auditLogs.regencyId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id))
    .limit(limit);

  const items = rows.map((row) => ({
    ...row.log,
    report_public_id: row.reportPublicId ?? null,
    regency_slug: row.regencySlug ?? null,
    regency_name:
      row.regencyName && row.regencyType
        ? formatRegencyDisplayName(row.regencyName, row.regencyType)
        : (row.regencyName ?? null),
  }));

  return { items, total: items.length };
}
