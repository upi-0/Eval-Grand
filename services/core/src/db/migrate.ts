import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(__dirname, '../../drizzle');

export async function runMigrations(connectionString: string = env.DATABASE_URL): Promise<void> {
  const migrationClient = postgres(connectionString, { max: 1 });
  try {
    const migrationDb = drizzle(migrationClient);
    await migrate(migrationDb, { migrationsFolder });
  } finally {
    await migrationClient.end({ timeout: 5 });
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runMigrations()
    .then(() => {
      console.log(`[core-migrate] Migrations applied successfully from ${migrationsFolder}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[core-migrate] Migration failed:', err);
      process.exit(1);
    });
}
