import { http, HttpResponse } from 'msw';

import { env } from '@/config/env';
import type { Booking, CreateBookingRequest } from '@/features/bookings/api';
import type { ConcertEvent } from '@/features/events/api';

import { sampleEvent, secondEvent } from './fixtures';

const api = (path: string) => `${env.VITE_API_BASE_URL}${path}`;

/**
 * In-memory stand-in for the backend, used by unit tests, Storybook and
 * `npm run dev:mock`. It mimics the API contract (status codes, error codes,
 * idempotent replays), not the real concurrency control, which lives in Postgres.
 */
function createMockDb() {
  const events: ConcertEvent[] = structuredClone([sampleEvent, secondEvent]);
  const bookings = new Map<string, Booking & { userId: string }>();
  const byIdempotencyKey = new Map<string, string>();
  return { events, bookings, byIdempotencyKey };
}

let db = createMockDb();

/** Reset mock data between tests. */
export function resetMockDb() {
  db = createMockDb();
}

const error = (status: number, code: string, message: string, details?: object) =>
  HttpResponse.json({ code, message, details }, { status });

type CreateBody = Omit<CreateBookingRequest, 'idempotencyKey'>;

export const handlers = [
  http.get(api('/health'), () => HttpResponse.json({ status: 'ok' })),

  http.get(api('/events'), () => HttpResponse.json(db.events)),

  http.get(api('/events/:eventId'), ({ params }) => {
    const event = db.events.find((e) => e.id === params.eventId);
    return event ? HttpResponse.json(event) : error(404, 'NOT_FOUND', 'Event not found');
  }),

  http.get(api('/bookings'), ({ request }) => {
    const userId = request.headers.get('x-user-id');
    return HttpResponse.json(
      [...db.bookings.values()].filter((b) => b.userId === userId).reverse(),
    );
  }),

  http.get(api('/bookings/:bookingId'), ({ params, request }) => {
    const booking = db.bookings.get(String(params.bookingId));
    if (booking?.userId !== request.headers.get('x-user-id')) {
      return error(404, 'NOT_FOUND', 'Booking not found');
    }
    return HttpResponse.json(booking);
  }),

  http.post(api('/bookings'), async ({ request }) => {
    const userId = request.headers.get('x-user-id') ?? 'anonymous';
    const key = request.headers.get('idempotency-key');
    if (!key) return error(400, 'VALIDATION_ERROR', 'Idempotency-Key header is required');

    const replayId = db.byIdempotencyKey.get(`${userId}:${key}`);
    const replay = replayId ? db.bookings.get(replayId) : undefined;
    if (replay) {
      return HttpResponse.json(replay, { status: 200, headers: { 'idempotent-replayed': 'true' } });
    }

    const body = (await request.json()) as CreateBody;
    const event = db.events.find((e) => e.id === body.eventId);
    if (!event) return error(404, 'NOT_FOUND', 'Event not found');

    // All-or-nothing: check every tier before taking any stock.
    for (const item of body.items) {
      const tier = event.tiers.find((t) => t.tier === item.tier);
      if (!tier || tier.available < item.quantity) {
        return error(409, 'INSUFFICIENT_INVENTORY', `Not enough ${item.tier} tickets left`, {
          tier: item.tier,
          requested: item.quantity,
          available: tier?.available ?? 0,
        });
      }
    }

    const items = body.items.map((item) => ({
      ...item,
      unitPriceCents: event.tiers.find((t) => t.tier === item.tier)?.priceCents ?? 0,
    }));
    const booking: Booking & { userId: string } = {
      id: crypto.randomUUID(),
      userId,
      eventId: event.id,
      status: 'CONFIRMED',
      items,
      totalCents: items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0),
      tickets: [],
      failureReason: null,
      holdExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      createdAt: new Date().toISOString(),
    };
    db.bookings.set(booking.id, booking);
    db.byIdempotencyKey.set(`${userId}:${key}`, booking.id);

    if (body.paymentToken === 'tok_declined') {
      booking.status = 'FAILED';
      booking.failureReason = 'CARD_DECLINED';
      return error(402, 'PAYMENT_FAILED', 'Payment was not successful', {
        bookingId: booking.id,
        reason: 'CARD_DECLINED',
      });
    }

    for (const item of body.items) {
      const tier = event.tiers.find((t) => t.tier === item.tier);
      if (!tier) continue;
      // Tickets are numbered in sale order: the next seq is "how many sold so far + 1".
      const alreadySold = tier.capacity - tier.available;
      for (let i = 1; i <= item.quantity; i++) {
        booking.tickets.push({ id: crypto.randomUUID(), tier: item.tier, seq: alreadySold + i });
      }
      tier.available -= item.quantity;
    }

    return HttpResponse.json(booking, { status: 201 });
  }),
];
