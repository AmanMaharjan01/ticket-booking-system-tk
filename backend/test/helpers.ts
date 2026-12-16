import { existsSync } from 'node:fs';

import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createPool, type Pool } from '../src/db/pool.js';
import { createEvent } from '../src/db/seed.js';
import type { Tier } from '../src/domain/tiers.js';
import {
  createSimulatedGateway,
  type PaymentGateway,
} from '../src/modules/bookings/payment-gateway.js';

if (existsSync('.env')) process.loadEnvFile('.env');

export async function createTestContext(options: { payments?: PaymentGateway } = {}) {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) throw new Error('TEST_DATABASE_URL is not set');

  const env = loadEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: testUrl,
    // Rate limiting is tested by the plugin itself; here it would only throttle the races.
    RATE_LIMIT_PER_MINUTE: '1000000',
    BOOKING_RATE_LIMIT_PER_MINUTE: '1000000',
  });
  // A realistic pool size, so concurrent requests really run in parallel transactions.
  const db = createPool(env.DATABASE_URL, 20);
  const payments = options.payments ?? createSimulatedGateway({ latencyMs: [0, 10] });
  const app = await buildApp({ env, db, payments });

  return {
    app,
    db,
    async close() {
      await app.close();
      await db.end();
    },
  };
}

export async function resetDb(db: Pool) {
  await db.query('TRUNCATE tickets, bookings, ticket_tiers, events CASCADE');
}

export function seedEvent(db: Pool, capacities: Partial<Record<Tier, number>>) {
  return createEvent(db, {
    name: 'Test Concert',
    venue: 'Test Arena',
    startsAt: new Date(Date.now() + 86_400_000),
    capacities: { VIP: 0, FRONT_ROW: 0, GA: 0, ...capacities },
  });
}

let keyCounter = 0;
export const newKey = () => `test-key-${Date.now()}-${++keyCounter}`;

export interface BookRequest {
  userId: string;
  eventId: string;
  items: { tier: Tier; quantity: number }[];
  idempotencyKey?: string;
  paymentToken?: 'tok_success' | 'tok_declined';
}

export function book(
  app: Awaited<ReturnType<typeof createTestContext>>['app'],
  { userId, eventId, items, idempotencyKey = newKey(), paymentToken }: BookRequest,
) {
  return app.inject({
    method: 'POST',
    url: '/api/bookings',
    headers: { 'x-user-id': userId, 'idempotency-key': idempotencyKey },
    payload: { eventId, items, ...(paymentToken && { paymentToken }) },
  });
}

/** Inventory snapshot straight from the tickets table. */
export async function ticketCounts(db: Pool, eventId: string, tier: Tier) {
  const { rows } = await db.query<{ status: string; count: number }>(
    `SELECT status, count(*)::int AS count FROM tickets
     WHERE event_id = $1 AND tier = $2 GROUP BY status`,
    [eventId, tier],
  );
  const counts = { AVAILABLE: 0, HELD: 0, SOLD: 0 };
  for (const row of rows) counts[row.status as keyof typeof counts] = row.count;
  return counts;
}
