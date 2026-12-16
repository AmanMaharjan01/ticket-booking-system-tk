import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { startHoldSweeper } from './jobs/hold-sweeper.js';

const env = loadEnv();
const db = createPool(env.DATABASE_URL, env.DB_POOL_MAX);

const app = await buildApp({
  env,
  db,
  logger: {
    level: env.LOG_LEVEL,
    // Pretty logs locally, structured JSON in production (for log aggregation).
    ...(env.NODE_ENV === 'development' && {
      transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } },
    }),
  },
});

const stopSweeper = startHoldSweeper(db, env.SWEEP_INTERVAL_SECONDS, app.log);

// Graceful shutdown: stop taking requests, let in-flight bookings finish, then close
// the pool. Orchestrators send SIGTERM before killing a container on deploy.
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  stopSweeper();
  try {
    await app.close();
    await db.end();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'error during shutdown');
    process.exit(1);
  }
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.PORT, host: env.HOST });
