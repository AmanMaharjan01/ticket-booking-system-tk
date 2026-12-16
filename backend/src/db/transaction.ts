import type { Pool, PoolClient } from './pool.js';

/** Postgres error codes for transient concurrency conflicts that are safe to retry. */
const RETRYABLE_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
]);

const MAX_ATTEMPTS = 3;

function isRetryable(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    RETRYABLE_CODES.has(error.code)
  );
}

/**
 * Run `work` inside a single READ COMMITTED transaction.
 *
 * READ COMMITTED is enough here because correctness comes from explicit row locks
 * (SELECT ... FOR UPDATE) and constraints, not from snapshot isolation. Deadlocks are
 * avoided by always locking rows in the same order, but if Postgres still reports a
 * transient conflict the whole transaction is retried with a small jittered backoff.
 */
export async function withTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (attempt < MAX_ATTEMPTS && isRetryable(error)) {
        await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 30));
        continue;
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
