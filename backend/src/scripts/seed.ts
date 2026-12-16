import { loadEnv } from '../config/env.js';
import { createPool } from '../db/pool.js';
import { seedDemoData } from '../db/seed.js';

const env = loadEnv();
const pool = createPool(env.DATABASE_URL, 2);

try {
  const { created } = await seedDemoData(pool);
  console.log(created ? `Seeded ${created} demo events.` : 'Events already exist; skipping seed.');
} finally {
  await pool.end();
}
