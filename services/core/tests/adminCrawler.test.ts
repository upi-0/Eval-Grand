import { describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import type { Database } from '../src/db/client.js';
import {
  listCrawlerTriggers,
  triggerCrawlerGather,
} from '../src/services/admin.service.js';
import { ServiceError } from '../src/services/responseAudit.service.js';

function createMockDbForInsert(returnedRow: { id: string; occurredAt: Date }) {
  const returning = vi.fn().mockResolvedValue([returnedRow]);
  const values = vi.fn().mockReturnValue({ returning });
  const insert = vi.fn().mockReturnValue({ values });

  return {
    db: { insert } as unknown as Database,
    insert,
    values,
    returning,
  };
}

function createMockDbForSelect(rows: Array<Record<string, unknown>>) {
  const limit = vi.fn().mockResolvedValue(rows);
  const orderBy = vi.fn().mockReturnValue({ limit });
  const where = vi.fn().mockReturnValue({ orderBy });
  const from = vi.fn().mockReturnValue({ where });
  const select = vi.fn().mockReturnValue({ from });

  return {
    db: { select } as unknown as Database,
    select,
    from,
    where,
    orderBy,
    limit,
  };
}

describe('admin crawler service', () => {
  const adminActor = {
    id: '01950000-0000-7000-8000-000000000099',
    displayLabel: 'Admin Sistem',
  };

  it('triggerCrawlerGather publishes exact wire payload and persists internal-only audit log', async () => {
    const occurredAt = new Date('2026-12-17T09:30:00.000Z');
    const mockDb = createMockDbForInsert({
      id: '01950000-0000-7000-8000-000000000111',
      occurredAt,
    });
    const publishFn = vi.fn().mockResolvedValue(undefined);

    const result = await triggerCrawlerGather(
      mockDb.db,
      {
        target: 'instagram.com',
        tags: ['bandung', 'jalanrusak'],
        note: 'Pantauan harian infrastruktur',
      },
      adminActor,
      publishFn,
    );

    expect(publishFn).toHaveBeenCalledTimes(1);
    expect(publishFn).toHaveBeenCalledWith(
      env.CRAWLER_RMQ_EXCHANGE,
      env.CRAWLER_RMQ_GATHER_ROUTING_KEY,
      {
        tags: ['bandung', 'jalanrusak'],
        target: 'instagram.com',
      },
    );

    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(mockDb.values).toHaveBeenCalledWith(
      expect.objectContaining({
        actorRole: 'ADMIN',
        actorUserId: adminActor.id,
        actorLabel: adminActor.displayLabel,
        action: 'CRAWLER_TRIGGERED',
        reportId: null,
        regencyId: null,
        reason: 'Pantauan harian infrastruktur',
        internalOnly: true,
        metadataJsonb: {
          target: 'instagram.com',
          tags: ['bandung', 'jalanrusak'],
          exchange: env.CRAWLER_RMQ_EXCHANGE,
          routing_key: env.CRAWLER_RMQ_GATHER_ROUTING_KEY,
        },
      }),
    );

    expect(result).toEqual({
      id: '01950000-0000-7000-8000-000000000111',
      target: 'instagram.com',
      tags: ['bandung', 'jalanrusak'],
      exchange: env.CRAWLER_RMQ_EXCHANGE,
      routing_key: env.CRAWLER_RMQ_GATHER_ROUTING_KEY,
      note: 'Pantauan harian infrastruktur',
      triggered_by: 'Admin Sistem',
      triggered_at: '2026-12-17T09:30:00.000Z',
    });
  });

  it('triggerCrawlerGather wraps RMQ failures in ServiceError(503, CRAWLER_QUEUE_UNAVAILABLE) without inserting audit log', async () => {
    const mockDb = createMockDbForInsert({
      id: '01950000-0000-7000-8000-000000000112',
      occurredAt: new Date(),
    });
    const publishFn = vi.fn().mockRejectedValue(new Error('ECONNREFUSED 127.0.0.1:5672'));

    await expect(
      triggerCrawlerGather(
        mockDb.db,
        {
          target: 'instagram.com',
          tags: ['banjirbandung'],
          note: 'Pemicuan crawler manual melalui Konsol Admin',
        },
        adminActor,
        publishFn,
      ),
    ).rejects.toMatchObject({
      name: 'ServiceError',
      statusCode: 503,
      code: 'CRAWLER_QUEUE_UNAVAILABLE',
    });

    try {
      await triggerCrawlerGather(
        mockDb.db,
        {
          target: 'instagram.com',
          tags: ['banjirbandung'],
          note: 'Pemicuan crawler manual melalui Konsol Admin',
        },
        adminActor,
        publishFn,
      );
    } catch (err) {
      expect(err).toBeInstanceOf(ServiceError);
    }

    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('listCrawlerTriggers maps audit log rows into structured trigger items and clamps limit', async () => {
    const t1 = new Date('2026-12-17T10:00:00.000Z');
    const t2 = new Date('2026-12-17T08:00:00.000Z');
    const mockDb = createMockDbForSelect([
      {
        id: '01950000-0000-7000-8000-000000000201',
        occurredAt: t1,
        actorLabel: 'Admin Sistem',
        reason: 'Trigger pagi',
        metadataJsonb: {
          target: 'instagram.com',
          tags: ['bandung', 'macet'],
          exchange: 'crawler',
          routing_key: 'gather',
        },
      },
      {
        id: '01950000-0000-7000-8000-000000000202',
        occurredAt: t2,
        actorLabel: 'Admin Cadangan',
        reason: 'Trigger fallback',
        metadataJsonb: null,
      },
    ]);

    const items = await listCrawlerTriggers(mockDb.db, 500);

    expect(mockDb.limit).toHaveBeenCalledWith(100);
    expect(items).toEqual([
      {
        id: '01950000-0000-7000-8000-000000000201',
        target: 'instagram.com',
        tags: ['bandung', 'macet'],
        exchange: 'crawler',
        routing_key: 'gather',
        note: 'Trigger pagi',
        triggered_by: 'Admin Sistem',
        triggered_at: '2026-12-17T10:00:00.000Z',
      },
      {
        id: '01950000-0000-7000-8000-000000000202',
        target: 'instagram.com',
        tags: [],
        exchange: env.CRAWLER_RMQ_EXCHANGE,
        routing_key: env.CRAWLER_RMQ_GATHER_ROUTING_KEY,
        note: 'Trigger fallback',
        triggered_by: 'Admin Cadangan',
        triggered_at: '2026-12-17T08:00:00.000Z',
      },
    ]);
  });
});
