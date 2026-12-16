import type { FastifyBaseLogger } from 'fastify';

import type { Pool } from '../../db/pool.js';
import { withTransaction } from '../../db/transaction.js';
import { tierOrder } from '../../domain/tiers.js';
import { AppError, notFound } from '../../lib/errors.js';
import * as repo from './bookings.repository.js';
import type { CreateBookingBody } from './bookings.schemas.js';
import type { PaymentGateway } from './payment-gateway.js';
import { hashBookingRequest } from './request-hash.js';

export interface BookingServiceDeps {
  db: Pool;
  payments: PaymentGateway;
  holdTtlSeconds: number;
  log: FastifyBaseLogger;
}

export interface CreateBookingInput extends CreateBookingBody {
  userId: string;
  idempotencyKey: string;
}

export type CreateBookingResult =
  | { outcome: 'created'; booking: repo.StoredBooking }
  | { outcome: 'replayed'; booking: repo.StoredBooking };

/**
 * Booking flow (three short steps, so no database lock is held while waiting on the
 * payment provider):
 *
 *   1. HOLD    (tx 1) claim the idempotency key + lock and hold the tickets, commit.
 *   2. PAY     (no tx) charge the simulated provider.
 *   3. SETTLE  (tx 2) HELD -> SOLD and booking CONFIRMED, or release tickets + FAILED.
 *
 * If the process dies between 1 and 3, the hold expires after HOLD_TTL_SECONDS and the
 * sweeper releases the tickets, so inventory can never be stuck forever.
 */
export function createBookingService({ db, payments, holdTtlSeconds, log }: BookingServiceDeps) {
  async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult> {
    const requestHash = hashBookingRequest(input);

    // ---- 1. HOLD ---------------------------------------------------------------
    const held = await withTransaction(db, async (client) => {
      // Prices come from the catalogue, never from the client.
      const prices = await repo.getTierPrices(client, input.eventId);
      if (prices.size === 0) throw notFound('Event');

      // Sorting by tier gives every transaction the same lock order (no deadlocks).
      const items = [...input.items]
        .sort((a, b) => tierOrder(a.tier) - tierOrder(b.tier))
        .map((item) => {
          const unitPriceCents = prices.get(item.tier);
          if (unitPriceCents === undefined) {
            throw new AppError(422, 'TIER_NOT_OFFERED', `${item.tier} is not sold for this event`);
          }
          return { ...item, unitPriceCents };
        });
      const totalCents = items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0);

      const inserted = await repo.insertPendingBooking(client, {
        userId: input.userId,
        eventId: input.eventId,
        idempotencyKey: input.idempotencyKey,
        requestHash,
        items,
        totalCents,
        holdTtlSeconds,
      });
      if (!inserted) return { kind: 'duplicate' as const };

      for (const item of items) {
        const got = await repo.holdTickets(client, {
          eventId: input.eventId,
          tier: item.tier,
          quantity: item.quantity,
          bookingId: inserted.id,
          heldUntil: inserted.holdExpiresAt,
        });
        if (got < item.quantity) {
          // Throwing rolls back the whole transaction: the booking row and any tickets
          // already held for other tiers disappear, as if the request never happened.
          // (So a retry with the same idempotency key simply tries again.)
          throw new AppError(
            409,
            'INSUFFICIENT_INVENTORY',
            `Not enough ${item.tier} tickets left`,
            {
              tier: item.tier,
              requested: item.quantity,
              // `got` tickets of this tier were just held by this same transaction and are
              // about to be released by the rollback, so they still count as available.
              available: got + (await repo.countAvailable(client, input.eventId, item.tier)),
            },
          );
        }
      }
      return { kind: 'held' as const, bookingId: inserted.id, totalCents };
    });

    if (held.kind === 'duplicate') {
      // Same key seen before: return the original booking instead of booking twice.
      const existing = await repo.findBookingByIdempotencyKey(
        db,
        input.userId,
        input.idempotencyKey,
      );
      if (!existing) throw new Error('Idempotency key conflict but booking not found');
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          422,
          'IDEMPOTENCY_KEY_REUSED',
          'This idempotency key was already used for a different booking request',
        );
      }
      return { outcome: 'replayed', booking: existing };
    }

    // ---- 2. PAY ----------------------------------------------------------------
    let payment: Awaited<ReturnType<PaymentGateway['charge']>>;
    try {
      payment = await payments.charge({
        idempotencyKey: held.bookingId,
        amountCents: held.totalCents,
        token: input.paymentToken,
      });
    } catch (error) {
      // Simulated provider: treat errors as a failed charge. With a real provider an
      // unknown outcome (timeout) would leave the booking PENDING and be reconciled from
      // the provider's webhook / status API instead of guessing.
      log.error({ err: error, bookingId: held.bookingId }, 'payment provider error');
      payment = { ok: false, reason: 'PROCESSOR_ERROR' };
    }

    // ---- 3. SETTLE -------------------------------------------------------------
    await withTransaction(db, async (client) => {
      const status = await repo.lockBookingStatus(client, held.bookingId);
      if (status !== 'PENDING') {
        // The sweeper expired this hold while payment was running (payment took longer
        // than the hold TTL). The tickets may already be resold, so we must not confirm.
        // A real system would refund the charge here.
        log.warn({ bookingId: held.bookingId, status }, 'booking no longer pending at settle');
        return;
      }

      if (payment.ok) {
        const sold = await repo.markTicketsSold(client, held.bookingId);
        const expected = input.items.reduce((sum, i) => sum + i.quantity, 0);
        if (sold !== expected) {
          // Cannot happen while the booking row is PENDING and locked; fail loudly and
          // roll back rather than confirm a partial order.
          throw new Error(`Invariant violated: sold ${sold} of ${expected} held tickets`);
        }
        await repo.setBookingStatus(client, held.bookingId, 'CONFIRMED');
      } else {
        await repo.releaseTickets(client, held.bookingId);
        await repo.setBookingStatus(client, held.bookingId, 'FAILED', payment.reason);
      }
    });

    const booking = await repo.findBooking(db, held.bookingId, input.userId);
    if (!booking) throw new Error('Booking vanished after settle');
    return { outcome: 'created', booking };
  }

  return {
    createBooking,
    getBooking: (bookingId: string, userId: string) => repo.findBooking(db, bookingId, userId),
    listBookings: (userId: string) => repo.listBookings(db, userId),
  };
}

export type BookingService = ReturnType<typeof createBookingService>;
