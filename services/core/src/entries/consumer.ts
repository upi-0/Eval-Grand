import type { ConsumeMessage } from 'amqplib';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { closeDb, db } from '../db/client.js';
import { closeRmq, connectRmq } from '../lib/rmq.js';
import { ingestCoreReport } from '../services/ingestion.service.js';
import { applyAuthorityAuditResult } from '../services/responseAudit.service.js';
import { runSlaSweep } from '../services/slaWorker.service.js';

let sweepRunning = false;
let sweepTimer: NodeJS.Timeout | null = null;

async function handleJsonMessage(
  msg: ConsumeMessage,
  handler: (parsed: unknown) => Promise<void>,
  ack: () => void,
  nack: (requeue: boolean) => void,
  label: string,
) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(msg.content.toString('utf-8'));
  } catch (err) {
    console.error(`[core-consumer][${label}] Malformed JSON, dropping:`, err);
    nack(false);
    return;
  }

  try {
    await handler(parsed);
    ack();
  } catch (err) {
    if (err instanceof ZodError) {
      console.error(
        `[core-consumer][${label}] Schema validation error, dropping:`,
        err.flatten(),
      );
      nack(false);
    } else {
      console.error(
        `[core-consumer][${label}] Transient processing error, requeuing:`,
        err,
      );
      nack(true);
    }
  }
}

async function startConsumer() {
  const conn = await connectRmq(env.RABBITMQ_URL);
  const ch = await conn.createChannel();
  await ch.prefetch(1);

  await ch.assertExchange(env.CORE_RMQ_EXCHANGE, 'direct', { durable: true });

  const reportQueue = `${env.CORE_RMQ_EXCHANGE}.${env.CORE_RMQ_REPORT_ROUTING_KEY}`;
  await ch.assertQueue(reportQueue, { durable: true });
  await ch.bindQueue(
    reportQueue,
    env.CORE_RMQ_EXCHANGE,
    env.CORE_RMQ_REPORT_ROUTING_KEY,
  );

  const auditQueue = `${env.CORE_RMQ_EXCHANGE}.${env.CORE_RMQ_AUDIT_RESULT_ROUTING_KEY}`;
  await ch.assertQueue(auditQueue, { durable: true });
  await ch.bindQueue(
    auditQueue,
    env.CORE_RMQ_EXCHANGE,
    env.CORE_RMQ_AUDIT_RESULT_ROUTING_KEY,
  );

  console.log(
    `[core-consumer] Listening on queues: ${reportQueue}, ${auditQueue}`,
  );

  await ch.consume(
    reportQueue,
    (msg) => {
      if (!msg) return;
      void handleJsonMessage(
        msg,
        async (parsed) => {
          const res = await ingestCoreReport(db, parsed);
          console.log(
            `[core-consumer][report] ${res.status} reportId=${res.reportId}`,
          );
        },
        () => ch.ack(msg),
        (requeue) => ch.nack(msg, false, requeue),
        'report',
      );
    },
    { noAck: false },
  );

  await ch.consume(
    auditQueue,
    (msg) => {
      if (!msg) return;
      void handleJsonMessage(
        msg,
        async (parsed) => {
          const res = await applyAuthorityAuditResult(db, parsed);
          console.log(
            `[core-consumer][audit_authority_message] ${res.status} responseId=${res.responseId}`,
          );
        },
        () => ch.ack(msg),
        (requeue) => ch.nack(msg, false, requeue),
        'audit_authority_message',
      );
    },
    { noAck: false },
  );

  // Start periodic SLA Clock sweep with non-overlapping guard
  const executeSweep = async () => {
    if (sweepRunning) return;
    sweepRunning = true;
    try {
      const result = await runSlaSweep(db);
      if (result.approachingCount > 0 || result.overdueCount > 0) {
        console.log(
          `[core-consumer][sla-sweep] approaching=${result.approachingCount} overdue=${result.overdueCount}`,
        );
      }
    } catch (err) {
      console.error('[core-consumer][sla-sweep] Failed:', err);
    } finally {
      sweepRunning = false;
    }
  };

  sweepTimer = setInterval(() => {
    void executeSweep();
  }, env.CORE_SLA_SWEEP_INTERVAL_MS);

  void executeSweep();
}

async function shutdown(signal: string) {
  console.log(`[core-consumer] Received ${signal}, shutting down...`);
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
  await Promise.allSettled([closeRmq(), closeDb()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

startConsumer().catch((err) => {
  console.error('[core-consumer] Fatal startup error:', err);
  process.exit(1);
});
