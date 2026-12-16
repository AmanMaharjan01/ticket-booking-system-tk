import type { Pool, PoolClient } from '../../db/pool.js';
import type { Tier } from '../../domain/tiers.js';
import type { BookingDto, BookingStatus } from './bookings.schemas.js';

type Db = Pool | PoolClient;

interface BookingRow {
  id: string;
  user_id: string;
  event_id: string;
  request_hash: string;
  status: BookingStatus;
  items: BookingDto['items'];
  total_cents: number;
  failure_reason: string | null;
  hold_expires_at: Date;
  created_at: Date;
  tickets: BookingDto['tickets'];
}

export interface StoredBooking extends BookingDto {
  requestHash: string;
}

const SELECT_BOOKING = `
  SELECT b.*,
         coalesce(
           json_agg(json_build_object('id', t.id, 'tier', t.tier, 'seq', t.seq)
                    ORDER BY t.tier, t.seq) FILTER (WHERE t.id IS NOT NULL),
           '[]'
         ) AS tickets
  FROM bookings b
  LEFT JOIN tickets t ON t.booking_id = b.id`;

function toBooking(row: BookingRow): StoredBooking {
  return {
    id: row.id,
    eventId: row.event_id,
    status: row.status,
    items: row.items,
    totalCents: row.total_cents,
    tickets: row.tickets,
    failureReason: row.failure_reason,
    holdExpiresAt: row.hold_expires_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    requestHash: row.request_hash,
  };
}

export async function getTierPrices(db: Db, eventId: string): Promise<Map<Tier, number>> {
  const { rows } = await db.query<{ tier: Tier; price_cents: number }>(
    'SELECT tier, price_cents FROM ticket_tiers WHERE event_id = $1',
    [eventId],
  );
  return new Map(rows.map((r) => [r.tier, r.price_cents]));
}

export async function findBooking(
  db: Db,
  bookingId: string,
  userId: string,
): Promise<StoredBooking | undefined> {
  const { rows } = await db.query<BookingRow>(
    `${SELECT_BOOKING} WHERE b.id = $1 AND b.user_id = $2 GROUP BY b.id`,
    [bookingId, userId],
  );
  return rows[0] && toBooking(rows[0]);
}

export async function findBookingByIdempotencyKey(
  db: Db,
  userId: string,
  idempotencyKey: string,
): Promise<StoredBooking | undefined> {
  const { rows } = await db.query<BookingRow>(
    `${SELECT_BOOKING} WHERE b.user_id = $1 AND b.idempotency_key = $2 GROUP BY b.id`,
    [userId, idempotencyKey],
  );
  return rows[0] && toBooking(rows[0]);
}

export async function listBookings(db: Db, userId: string): Promise<StoredBooking[]> {
  const { rows } = await db.query<BookingRow>(
    `${SELECT_BOOKING} WHERE b.user_id = $1 GROUP BY b.id ORDER BY b.created_at DESC LIMIT 50`,
    [userId],
  );
  return rows.map(toBooking);
}

interface NewBooking {
  userId: string;
  eventId: string;
  idempotencyKey: string;
  requestHash: string;
  items: BookingDto['items'];
  totalCents: number;
  holdTtlSeconds: number;
}

/**
 * Claim the idempotency key by inserting the PENDING booking.
 *
 * `ON CONFLICT DO NOTHING` on the (user_id, idempotency_key) unique constraint makes
 * this the single gate for duplicates: if two identical requests race, the second
 * INSERT waits on the first one's uncommitted row, then sees the conflict and returns
 * nothing. Returns the new booking id, or undefined if the key was already used.
 *
 * Expiry uses the database clock (`now()`), so app servers with skewed clocks agree.
 */
export async function insertPendingBooking(
  client: PoolClient,
  b: NewBooking,
): Promise<{ id: string; holdExpiresAt: Date } | undefined> {
  const { rows } = await client.query<{ id: string; hold_expires_at: Date }>(
    `INSERT INTO bookings
       (user_id, event_id, idempotency_key, request_hash, items, total_cents, hold_expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7))
     ON CONFLICT ON CONSTRAINT bookings_idempotency_uq DO NOTHING
     RETURNING id, hold_expires_at`,
    [
      b.userId,
      b.eventId,
      b.idempotencyKey,
      b.requestHash,
      JSON.stringify(b.items),
      b.totalCents,
      b.holdTtlSeconds,
    ],
  );
  const row = rows[0];
  return row && { id: row.id, holdExpiresAt: row.hold_expires_at };
}

/**
 * THE double-booking guard. Atomically picks up to `quantity` free tickets of a tier
 * and marks them HELD for this booking.
 *
 * - `FOR UPDATE` row-locks the chosen tickets until our transaction ends. A second
 *   transaction can never lock the same row at the same time, and under READ COMMITTED
 *   Postgres re-checks `status = 'AVAILABLE'` on the latest row version after the lock
 *   is taken, so a ticket that was just sold is never picked again.
 * - `SKIP LOCKED` makes concurrent buyers skip rows someone else is locking and take
 *   the next free ones, instead of queueing behind each other. This keeps the booking
 *   path fast under a rush (no hot row), at the cost that a buyer may see "sold out"
 *   for tickets another in-flight transaction is about to roll back (they can retry).
 * - The UPDATE only touches the locked rows, so the check and the write are one atomic
 *   step: there is no window between "is it free?" and "take it".
 *
 * Returns how many tickets were held; fewer than `quantity` means not enough stock and
 * the caller must roll back (which also releases the partial hold).
 */
export async function holdTickets(
  client: PoolClient,
  params: { eventId: string; tier: Tier; quantity: number; bookingId: string; heldUntil: Date },
): Promise<number> {
  const { rowCount } = await client.query(
    `WITH picked AS (
       SELECT id FROM tickets
       WHERE event_id = $1 AND tier = $2 AND status = 'AVAILABLE'
       ORDER BY seq
       LIMIT $3
       FOR UPDATE SKIP LOCKED
     )
     UPDATE tickets t
     SET status = 'HELD', booking_id = $4, held_until = $5
     FROM picked
     WHERE t.id = picked.id`,
    [params.eventId, params.tier, params.quantity, params.bookingId, params.heldUntil],
  );
  return rowCount ?? 0;
}

export async function countAvailable(client: PoolClient, eventId: string, tier: Tier) {
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM tickets
     WHERE event_id = $1 AND tier = $2 AND status = 'AVAILABLE'`,
    [eventId, tier],
  );
  return rows[0]?.count ?? 0;
}

/**
 * Lock the booking row. Every path that changes a booking's state (confirm, fail,
 * expire) takes this lock first and only then touches its tickets: one consistent
 * lock order (booking -> tickets) everywhere means these paths cannot deadlock, and
 * exactly one of them wins for a given booking.
 */
export async function lockBookingStatus(
  client: PoolClient,
  bookingId: string,
): Promise<BookingStatus | undefined> {
  const { rows } = await client.query<{ status: BookingStatus }>(
    'SELECT status FROM bookings WHERE id = $1 FOR UPDATE',
    [bookingId],
  );
  return rows[0]?.status;
}

/** HELD -> SOLD for every ticket of the booking. Returns the number of tickets sold. */
export async function markTicketsSold(client: PoolClient, bookingId: string): Promise<number> {
  const { rowCount } = await client.query(
    `UPDATE tickets SET status = 'SOLD', held_until = NULL
     WHERE booking_id = $1 AND status = 'HELD'`,
    [bookingId],
  );
  return rowCount ?? 0;
}

/** HELD -> AVAILABLE: give the booking's tickets back to the pool. */
export async function releaseTickets(client: PoolClient, bookingId: string): Promise<number> {
  const { rowCount } = await client.query(
    `UPDATE tickets SET status = 'AVAILABLE', booking_id = NULL, held_until = NULL
     WHERE booking_id = $1 AND status = 'HELD'`,
    [bookingId],
  );
  return rowCount ?? 0;
}

export async function setBookingStatus(
  client: PoolClient,
  bookingId: string,
  status: BookingStatus,
  failureReason: string | null = null,
): Promise<void> {
  await client.query(
    'UPDATE bookings SET status = $2, failure_reason = $3, updated_at = now() WHERE id = $1',
    [bookingId, status, failureReason],
  );
}

/**
 * Expire PENDING bookings whose hold ran out (e.g. the server crashed mid-payment) and
 * return their tickets to the pool, in one statement.
 *
 * Locks bookings first, then tickets (same order as confirm/fail). `SKIP LOCKED` means
 * a booking currently being confirmed is left alone, and several API instances can run
 * the sweeper at once without stepping on each other.
 */
export async function expireStaleHolds(
  db: Db,
  batchSize = 500,
): Promise<{ bookings: number; tickets: number }> {
  const { rows } = await db.query<{ bookings: number; tickets: number }>(
    `WITH expired AS (
       UPDATE bookings
       SET status = 'EXPIRED', failure_reason = 'HOLD_EXPIRED', updated_at = now()
       WHERE id IN (
         SELECT id FROM bookings
         WHERE status = 'PENDING' AND hold_expires_at < now()
         ORDER BY hold_expires_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id
     ), released AS (
       UPDATE tickets
       SET status = 'AVAILABLE', booking_id = NULL, held_until = NULL
       WHERE status = 'HELD' AND booking_id IN (SELECT id FROM expired)
       RETURNING id
     )
     SELECT (SELECT count(*)::int FROM expired) AS bookings,
            (SELECT count(*)::int FROM released) AS tickets`,
    [batchSize],
  );
  return rows[0] ?? { bookings: 0, tickets: 0 };
}
