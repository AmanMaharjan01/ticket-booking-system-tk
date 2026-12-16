import pg from 'pg';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

export function createPool(connectionString: string, max = 20): pg.Pool {
  return new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // Never let one slow query hold row locks (and block other buyers) indefinitely.
    statement_timeout: 5_000,
    // Kill sessions that sit idle inside an open transaction while holding locks.
    idle_in_transaction_session_timeout: 10_000,
    application_name: 'booking-api',
  });
}
