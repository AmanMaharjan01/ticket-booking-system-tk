import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { book, createTestContext, resetDb, seedEvent, ticketCounts } from './helpers.js';

/*
 * These tests fire many booking requests at once. Each request runs in its own
 * transaction on its own pooled connection, so they genuinely race inside Postgres.
 */
describe('double-booking under concurrency', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(() => ctx.close());
  beforeEach(() => resetDb(ctx.db));

  it('50 users racing for 5 VIP tickets: exactly 5 succeed, no ticket sold twice', async () => {
    const eventId = await seedEvent(ctx.db, { VIP: 5 });

    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        book(ctx.app, { userId: `user-${i}`, eventId, items: [{ tier: 'VIP', quantity: 1 }] }),
      ),
    );

    const statuses = responses.map((r) => r.statusCode);
    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 409)).toHaveLength(45);
    for (const r of responses.filter((r) => r.statusCode === 409)) {
      expect(r.json()).toMatchObject({ code: 'INSUFFICIENT_INVENTORY' });
    }

    // Every confirmed booking owns a different ticket.
    const soldTicketIds = responses
      .filter((r) => r.statusCode === 201)
      .flatMap((r) => r.json<{ tickets: { id: string }[] }>().tickets.map((t) => t.id));
    expect(new Set(soldTicketIds).size).toBe(5);

    expect(await ticketCounts(ctx.db, eventId, 'VIP')).toEqual({ AVAILABLE: 0, HELD: 0, SOLD: 5 });
  });

  it('mixed quantities never oversell and every booking gets exactly what it asked for', async () => {
    const capacity = 25;
    const eventId = await seedEvent(ctx.db, { GA: capacity });

    const requests = Array.from({ length: 40 }, (_, i) => ({
      userId: `user-${i}`,
      quantity: (i % 3) + 1,
    }));
    const responses = await Promise.all(
      requests.map(({ userId, quantity }) =>
        book(ctx.app, { userId, eventId, items: [{ tier: 'GA', quantity }] }),
      ),
    );

    let soldByResponses = 0;
    const ticketIds: string[] = [];
    responses.forEach((r, i) => {
      if (r.statusCode === 201) {
        const body = r.json<{ tickets: { id: string }[] }>();
        expect(body.tickets).toHaveLength(requests[i]?.quantity ?? -1);
        soldByResponses += body.tickets.length;
        ticketIds.push(...body.tickets.map((t) => t.id));
      } else {
        expect(r.statusCode).toBe(409);
      }
    });

    const counts = await ticketCounts(ctx.db, eventId, 'GA');
    expect(counts.SOLD).toBe(soldByResponses);
    expect(counts.SOLD).toBeLessThanOrEqual(capacity);
    expect(counts.HELD).toBe(0);
    expect(counts.AVAILABLE + counts.SOLD).toBe(capacity);
    expect(new Set(ticketIds).size).toBe(ticketIds.length);
  });

  it('a multi-tier booking is all-or-nothing', async () => {
    const eventId = await seedEvent(ctx.db, { VIP: 1, GA: 2 });

    // Tiers are locked in VIP -> FRONT_ROW -> GA order, so the VIP ticket is held
    // first and then GA runs out.
    const res = await book(ctx.app, {
      userId: 'greedy',
      eventId,
      items: [
        { tier: 'GA', quantity: 3 },
        { tier: 'VIP', quantity: 1 },
      ],
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'INSUFFICIENT_INVENTORY',
      details: { tier: 'GA', requested: 3, available: 2 },
    });
    // The VIP ticket held earlier in the same transaction was rolled back too.
    expect(await ticketCounts(ctx.db, eventId, 'VIP')).toEqual({ AVAILABLE: 1, HELD: 0, SOLD: 0 });
    expect(await ticketCounts(ctx.db, eventId, 'GA')).toEqual({ AVAILABLE: 2, HELD: 0, SOLD: 0 });
  });

  it('opposite-order multi-tier bookings racing each other do not deadlock', async () => {
    const eventId = await seedEvent(ctx.db, { VIP: 20, GA: 20 });

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        book(ctx.app, {
          userId: `user-${i}`,
          eventId,
          items:
            i % 2 === 0
              ? [
                  { tier: 'VIP', quantity: 1 },
                  { tier: 'GA', quantity: 1 },
                ]
              : [
                  { tier: 'GA', quantity: 1 },
                  { tier: 'VIP', quantity: 1 },
                ],
        }),
      ),
    );

    expect(responses.every((r) => r.statusCode === 201)).toBe(true);
    expect(await ticketCounts(ctx.db, eventId, 'VIP')).toMatchObject({ SOLD: 20 });
    expect(await ticketCounts(ctx.db, eventId, 'GA')).toMatchObject({ SOLD: 20 });
  });
});
