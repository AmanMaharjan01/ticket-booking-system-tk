import type { FastifyBaseLogger } from 'fastify';

import type { Pool } from '../db/pool.js';
import { expireStaleHolds } from '../modules/bookings/bookings.repository.js';

/**
 * Periodically returns tickets from abandoned holds (process crash mid-payment, etc.)
 * to the pool. Safe to run on every API instance at once: the SQL uses SKIP LOCKED.
 */
export function startHoldSweeper(db: Pool, intervalSeconds: number, log: FastifyBaseLogger) {
  let running = false;

  const timer = setInterval(() => {
    if (running) return; // never overlap runs on one instance
    running = true;
    expireStaleHolds(db)
      .then((result) => {
        if (result.bookings > 0) log.info(result, 'released expired ticket holds');
      })
      .catch((err: unknown) => {
        log.error({ err }, 'hold sweeper failed');
      })
      .finally(() => {
        running = false;
      });
  }, intervalSeconds * 1000);

  // Don't keep the process alive just for the sweeper.
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
