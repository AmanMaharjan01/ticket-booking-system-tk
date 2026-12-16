import { existsSync } from 'node:fs';

import { runner } from 'node-pg-migrate';
import pg from 'pg';

/**
 * Prepares a throwaway database for the integration suite: wipes the schema and runs
 * all migrations. Refuses to touch any database whose name doesn't end in `_test`.
 */
export default async function setup() {
  if (existsSync('.env')) process.loadEnvFile('.env');

  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Start Postgres with `docker compose up -d postgres` ' +
        'and copy backend/.env.example to backend/.env.',
    );
  }
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to wipe "${dbName}": test database names must end in _test`);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  } finally {
    await client.end();
  }

  await runner({
    databaseUrl: url,
    dir: 'migrations',
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => undefined,
  });
}
