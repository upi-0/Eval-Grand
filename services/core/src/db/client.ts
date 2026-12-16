import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../config/env.js';
import * as schema from './schema/index.js';

export type Database = PostgresJsDatabase<typeof schema>;

export function createDbClient(connectionString: string = env.DATABASE_URL) {
  const sql = postgres(connectionString, {
    max: 20,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  const db = drizzle(sql, { schema });
  return { db, sql };
}

const singleton = createDbClient();

export const sqlClient = singleton.sql;
export const db: Database = singleton.db;

export async function closeDb(): Promise<void> {
  await sqlClient.end({ timeout: 5 });
}
