import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { closeDb, db, type Database } from './client.js';
import { users } from './schema/index.js';
import { hashPassword } from '../lib/auth.js';
import { newUuidV7 } from '../lib/ids.js';
import { ingestCoreReport } from '../services/ingestion.service.js';

export async function seedBootstrapUsers(database: Database = db) {
  const adminEmail = env.CORE_ADMIN_EMAIL.trim().toLowerCase();
  const verifierEmail = env.CORE_VERIFIER_EMAIL.trim().toLowerCase();

  const [adminHash, verifierHash] = await Promise.all([
    hashPassword(env.CORE_ADMIN_PASSWORD),
    hashPassword(env.CORE_VERIFIER_PASSWORD),
  ]);

  await database
    .insert(users)
    .values({
      id: newUuidV7(),
      email: adminEmail,
      passwordHash: adminHash,
      role: 'ADMIN',
      displayLabel: 'Admin Operasional',
      authorityId: null,
    })
    .onConflictDoNothing({ target: users.email });

  await database
    .insert(users)
    .values({
      id: newUuidV7(),
      email: verifierEmail,
      passwordHash: verifierHash,
      role: 'VERIFIER',
      displayLabel: 'Verifikator Independen #01',
      authorityId: null,
    })
    .onConflictDoNothing({ target: users.email });

  return { adminEmail, verifierEmail };
}

export async function ingestFromFile(
  filePath: string,
  database: Database = db,
) {
  const resolved = path.resolve(process.cwd(), filePath);
  const raw = await fs.readFile(resolved, 'utf-8');
  const parsed = JSON.parse(raw) as unknown;

  const items: Array<{ payload: unknown; publicId?: string }> = [];
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      if (entry && typeof entry === 'object' && 'payload' in entry) {
        const rec = entry as { payload: unknown; report_id?: string };
        items.push({ payload: rec.payload, publicId: rec.report_id });
      } else {
        items.push({ payload: entry });
      }
    }
  } else {
    items.push({ payload: parsed });
  }

  let ingested = 0;
  let duplicate = 0;
  for (const item of items) {
    const res = await ingestCoreReport(database, item.payload, {
      publicId: item.publicId,
    });
    if (res.status === 'ingested') ingested += 1;
    else duplicate += 1;
  }

  return { total: items.length, ingested, duplicate };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const ingestIdx = process.argv.indexOf('--ingest-file');
  const ingestPath =
    ingestIdx !== -1 && process.argv[ingestIdx + 1]
      ? process.argv[ingestIdx + 1]
      : null;

  (async () => {
    const bootstrapped = await seedBootstrapUsers(db);
    console.log(
      `[core-seed] Bootstrapped users: ADMIN=${bootstrapped.adminEmail}, VERIFIER=${bootstrapped.verifierEmail}`,
    );

    if (ingestPath) {
      const summary = await ingestFromFile(ingestPath, db);
      console.log(
        `[core-seed] Ingested ${ingestPath}: total=${summary.total}, ingested=${summary.ingested}, duplicate=${summary.duplicate}`,
      );
    }
  })()
    .then(async () => {
      await closeDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[core-seed] Failed:', err);
      await closeDb();
      process.exit(1);
    });
}
