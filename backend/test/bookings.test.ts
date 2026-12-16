import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Pool } from '../src/db/pool.js';
import { expireStaleHolds } from '../src/modules/bookings/bookings.repository.js';
import type { PaymentGateway } from '../src/modules/bookings/payment-gateway.js';
import { book, createTestContext, newKey, resetDb, seedEvent, ticketCounts } from './helpers.js';

describe('bookings API', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(() => ctx.close());
  beforeEach(() => resetDb(ctx.db));

  it('books tickets at catalogue prices and updates availability', async () => {
    const eventId = await seedEvent(ctx.db, { VIP: 5, FRONT_ROW: 5, GA: 5 });

    const res = await book(ctx.app, {
      userId: 'alice',
      eventId,
      items: [
        { tier: 'VIP', quantity: 1 },
        { tier: 'GA', quantity: 2 },
      ],
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      status: 'CONFIRMED',
      totalCents: 100_00 + 2 * 10_00,
      failureReason: null,
    });

    const event = await ctx.app.inject({ url: `/api/events/${eventId}` });
    expect(event.json()).toMatchObject({
      tiers: [
        { tier: 'VIP', available: 4, capacity: 5, priceCents: 100_00 },
        { tier: 'FRONT_ROW', available: 5, capacity: 5, priceCents: 50_00 },
        { tier: 'GA', available: 3, capacity: 5, priceCents: 10_00 },
      ],
    });
  });

  it('rejects invalid requests', async () => {
    const eventId = await seedEvent(ctx.db, { GA: 5 });

    const zero = await book(ctx.app, {
      userId: 'a',
      eventId,
      items: [{ tier: 'GA', quantity: 0 }],
    });
    expect(zero.statusCode).toBe(400);
    expect(zero.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const noKey = await ctx.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { 'x-user-id': 'a' },
      payload: { eventId, items: [{ tier: 'GA', quantity: 1 }] },
    });
    expect(noKey.statusCode).toBe(400);

    const missingEvent = await book(ctx.app, {
      userId: 'a',
      eventId: crypto.randomUUID(),
      items: [{ tier: 'GA', quantity: 1 }],
    });
    expect(missingEvent.statusCode).toBe(404);
  });

  describe('idempotency', () => {
    it('10 concurrent retries with one key create exactly one booking', async () => {
      const eventId = await seedEvent(ctx.db, { GA: 10 });
      const idempotencyKey = newKey();

      const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
          book(ctx.app, {
            userId: 'bob',
            eventId,
            idempotencyKey,
            items: [{ tier: 'GA', quantity: 2 }],
          }),
        ),
      );

      // One request did the work; the rest got the same booking back (done or in progress).
      expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
      for (const r of responses) expect([200, 201, 202]).toContain(r.statusCode);
      expect(new Set(responses.map((r) => r.json<{ id: string }>().id)).size).toBe(1);

      expect(await ticketCounts(ctx.db, eventId, 'GA')).toMatchObject({ SOLD: 2, AVAILABLE: 8 });
      const { rows } = await ctx.db.query('SELECT id FROM bookings');
      expect(rows).toHaveLength(1);
    });

    it('replays the original result after completion', async () => {
      const eventId = await seedEvent(ctx.db, { GA: 10 });
      const request = {
        userId: 'carol',
        eventId,
        idempotencyKey: newKey(),
        items: [{ tier: 'GA' as const, quantity: 1 }],
      };

      const first = await book(ctx.app, request);
      const second = await book(ctx.app, request);

      expect(first.statusCode).toBe(201);
      expect(second.statusCode).toBe(200);
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(second.json()).toEqual(first.json());
    });

    it('rejects reusing a key for a different request', async () => {
      const eventId = await seedEvent(ctx.db, { GA: 10 });
      const idempotencyKey = newKey();

      await book(ctx.app, {
        userId: 'dan',
        eventId,
        idempotencyKey,
        items: [{ tier: 'GA', quantity: 1 }],
      });
      const res = await book(ctx.app, {
        userId: 'dan',
        eventId,
        idempotencyKey,
        items: [{ tier: 'GA', quantity: 3 }],
      });

      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    });

    it('scopes keys per user', async () => {
      const eventId = await seedEvent(ctx.db, { GA: 10 });
      const idempotencyKey = newKey();
      const items = [{ tier: 'GA' as const, quantity: 1 }];

      const a = await book(ctx.app, { userId: 'erin', eventId, idempotencyKey, items });
      const b = await book(ctx.app, { userId: 'frank', eventId, idempotencyKey, items });

      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      expect(a.json<{ id: string }>().id).not.toBe(b.json<{ id: string }>().id);
    });
  });

  describe('payment', () => {
    it('a declined payment fails the booking and releases its tickets', async () => {
      const eventId = await seedEvent(ctx.db, { VIP: 2 });

      const res = await book(ctx.app, {
        userId: 'gina',
        eventId,
        paymentToken: 'tok_declined',
        items: [{ tier: 'VIP', quantity: 2 }],
      });

      expect(res.statusCode).toBe(402);
      expect(res.json()).toMatchObject({
        code: 'PAYMENT_FAILED',
        details: { reason: 'CARD_DECLINED' },
      });
      expect(await ticketCounts(ctx.db, eventId, 'VIP')).toEqual({
        AVAILABLE: 2,
        HELD: 0,
        SOLD: 0,
      });

      // The released tickets can be bought by someone else.
      const retry = await book(ctx.app, {
        userId: 'hank',
        eventId,
        items: [{ tier: 'VIP', quantity: 2 }],
      });
      expect(retry.statusCode).toBe(201);
    });
  });

  it('lists only the current user’s bookings', async () => {
    const eventId = await seedEvent(ctx.db, { GA: 10 });
    await book(ctx.app, { userId: 'ivy', eventId, items: [{ tier: 'GA', quantity: 1 }] });
    await book(ctx.app, { userId: 'jack', eventId, items: [{ tier: 'GA', quantity: 1 }] });

    const res = await ctx.app.inject({ url: '/api/bookings', headers: { 'x-user-id': 'ivy' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(1);
  });
});

describe('expired holds', () => {
  it('the sweeper releases tickets of abandoned PENDING bookings', async () => {
    // A gateway that never answers simulates a server that died mid-payment.
    const hanging: PaymentGateway = { charge: () => new Promise(() => undefined) };
    const ctx = await createTestContext({ payments: hanging });
    try {
      await resetDb(ctx.db);
      const eventId = await seedEvent(ctx.db, { GA: 3 });

      void book(ctx.app, { userId: 'kim', eventId, items: [{ tier: 'GA', quantity: 3 }] });
      await expect.poll(() => ticketCounts(ctx.db, eventId, 'GA')).toMatchObject({ HELD: 3 });

      // Fast-forward: pretend the hold TTL has passed.
      await ctx.db.query(
        "UPDATE bookings SET hold_expires_at = now() - interval '1 second' WHERE status = 'PENDING'",
      );
      expect(await expireStaleHolds(ctx.db)).toEqual({ bookings: 1, tickets: 3 });

      expect(await ticketCounts(ctx.db, eventId, 'GA')).toEqual({ AVAILABLE: 3, HELD: 0, SOLD: 0 });
      const { rows } = await ctx.db.query<{ status: string }>('SELECT status FROM bookings');
      expect(rows[0]?.status).toBe('EXPIRED');
    } finally {
      await ctx.db.end().catch(() => undefined);
    }
  });

  it('a payment that finishes after its hold expired is not confirmed', async () => {
    // The gateway needs the pool, which only exists once the context is created.
    const shared: { db?: Pool } = {};
    // Payment "takes so long" that the sweeper expires the hold before it returns.
    const slow: PaymentGateway = {
      async charge() {
        if (!shared.db) throw new Error('db not ready');
        await shared.db.query(
          "UPDATE bookings SET hold_expires_at = now() - interval '1 second' WHERE status = 'PENDING'",
        );
        await expireStaleHolds(shared.db);
        return { ok: true, paymentId: 'pay_late' };
      },
    };
    const ctx = await createTestContext({ payments: slow });
    shared.db = ctx.db;
    try {
      await resetDb(ctx.db);
      const eventId = await seedEvent(ctx.db, { VIP: 1 });

      const res = await book(ctx.app, {
        userId: 'lee',
        eventId,
        items: [{ tier: 'VIP', quantity: 1 }],
      });

      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'BOOKING_EXPIRED' });
      expect(await ticketCounts(ctx.db, eventId, 'VIP')).toEqual({
        AVAILABLE: 1,
        HELD: 0,
        SOLD: 0,
      });
    } finally {
      await ctx.close();
    }
  });
});
