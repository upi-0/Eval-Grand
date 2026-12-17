import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  auditLogs,
  reportAuthorities,
  reports,
  slaEscalations,
} from '../db/schema/index.js';
import { newUuidV7 } from '../lib/ids.js';

export interface SlaSweepResult {
  approachingCount: number;
  overdueCount: number;
}

export async function runSlaSweep(db: Database): Promise<SlaSweepResult> {
  return db.transaction(async (tx) => {
    // 1. Transition active on_track published tickets within 6 hours of deadline to approaching
    const approachingUpdated = await tx
      .update(reports)
      .set({
        slaStatus: 'approaching',
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(reports.publishingDecision, 'auto_publish'),
          eq(reports.slaStatus, 'on_track'),
          sql`${reports.slaDeadlineAt} IS NOT NULL`,
          sql`${reports.slaDeadlineAt} > NOW()`,
          sql`${reports.slaDeadlineAt} <= NOW() + INTERVAL '6 hours'`,
        ),
      )
      .returning({ id: reports.id });

    // 2. Lock overdue active published tickets with FOR UPDATE SKIP LOCKED
    const overdueRows = await tx
      .select({
        id: reports.id,
        publicId: reports.publicId,
        regencyId: reports.regencyId,
        slaDeadlineAt: reports.slaDeadlineAt,
      })
      .from(reports)
      .where(
        and(
          eq(reports.publishingDecision, 'auto_publish'),
          inArray(reports.slaStatus, [
            'on_track',
            'approaching',
            'normative',
            'disputed',
          ]),
          sql`${reports.slaDeadlineAt} IS NOT NULL`,
          lte(reports.slaDeadlineAt, sql`NOW()`),
        ),
      )
      .for('update', { skipLocked: true });

    for (const row of overdueRows) {
      await tx
        .update(reports)
        .set({
          slaStatus: 'overdue',
          slaEscalatedAt: sql`NOW()`,
          updatedAt: sql`NOW()`,
        })
        .where(eq(reports.id, row.id));

      const assignedAuthorities = await tx
        .select({ authorityId: reportAuthorities.authorityId })
        .from(reportAuthorities)
        .where(eq(reportAuthorities.reportId, row.id));

      if (assignedAuthorities.length > 0) {
        for (const auth of assignedAuthorities) {
          await tx.insert(slaEscalations).values({
            id: newUuidV7(),
            reportId: row.id,
            authorityId: auth.authorityId,
            reason: 'sla_overdue',
            escalationLevel: 1,
            previousDeadlineAt: row.slaDeadlineAt,
            newDeadlineAt: null,
            notifiedTarget: 'Pimpinan Daerah / Kepala OPD',
          });
        }
      } else {
        await tx.insert(slaEscalations).values({
          id: newUuidV7(),
          reportId: row.id,
          authorityId: null,
          reason: 'sla_overdue',
          escalationLevel: 1,
          previousDeadlineAt: row.slaDeadlineAt,
          newDeadlineAt: null,
          notifiedTarget: 'Pimpinan Daerah / Kepala OPD',
        });
      }

      await tx.insert(auditLogs).values({
        id: newUuidV7(),
        actorRole: 'SLA_WORKER',
        actorLabel: 'Public SLA Clock Worker',
        action: 'SLA_OVERDUE_ESCALATION',
        reportId: row.id,
        regencyId: row.regencyId,
        reason: `Batas waktu SLA terlewati untuk laporan ${row.publicId}; eskalasi otomatis dicatat.`,
        metadataJsonb: {
          previous_deadline_at: row.slaDeadlineAt?.toISOString() ?? null,
          escalation_level: 1,
        },
        internalOnly: false,
      });
    }

    return {
      approachingCount: approachingUpdated.length,
      overdueCount: overdueRows.length,
    };
  });
}
