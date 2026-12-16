import { type FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { AppError, notFound } from '../../lib/errors.js';
import { errorResponseSchema } from '../../plugins/error-handler.js';
import type { StoredBooking } from './bookings.repository.js';
import {
  bookingParamsSchema,
  bookingSchema,
  createBookingBodySchema,
  createBookingHeadersSchema,
  userHeadersSchema,
} from './bookings.schemas.js';

/** Strip internal fields before sending a booking to the client. */
const toDto = ({ requestHash: _requestHash, ...booking }: StoredBooking) => booking;

export interface BookingsRoutesOptions {
  /** Max booking attempts per user per minute. */
  bookingRateLimitPerMinute: number;
}

export const bookingsRoutes: FastifyPluginAsyncZod<BookingsRoutesOptions> = async (app, opts) => {
  app.post(
    '/bookings',
    {
      // Tighter limit on the write path than on reads, keyed per user (falling back to
      // IP), so one client hammering "Book" cannot starve everyone else.
      config: {
        rateLimit: {
          max: opts.bookingRateLimitPerMinute,
          timeWindow: '1 minute',
          keyGenerator: (request) => {
            const userId = request.headers['x-user-id'];
            return typeof userId === 'string' ? `user:${userId}` : `ip:${request.ip}`;
          },
        },
      },
      schema: {
        tags: ['bookings'],
        summary: 'Book tickets (idempotent: retry with the same Idempotency-Key)',
        headers: createBookingHeadersSchema,
        body: createBookingBodySchema,
        response: {
          201: bookingSchema,
          200: bookingSchema,
          202: bookingSchema,
          402: errorResponseSchema,
          409: errorResponseSchema,
          422: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { booking, outcome } = await app.bookings.createBooking({
        ...request.body,
        userId: request.headers['x-user-id'],
        idempotencyKey: request.headers['idempotency-key'],
      });

      if (outcome === 'replayed') reply.header('idempotent-replayed', 'true');

      // The HTTP status reflects the booking's state, both for a fresh request and for a
      // replay, so a client that retries gets the same answer it would have got first.
      switch (booking.status) {
        case 'CONFIRMED':
          return reply.code(outcome === 'created' ? 201 : 200).send(toDto(booking));
        case 'PENDING':
          // An identical request is still being processed; poll GET /bookings/:id.
          return reply.code(202).send(toDto(booking));
        case 'FAILED':
          throw new AppError(402, 'PAYMENT_FAILED', 'Payment was not successful', {
            bookingId: booking.id,
            reason: booking.failureReason,
          });
        case 'EXPIRED':
          throw new AppError(409, 'BOOKING_EXPIRED', 'The ticket hold expired before payment', {
            bookingId: booking.id,
          });
      }
    },
  );

  app.get(
    '/bookings',
    {
      schema: {
        tags: ['bookings'],
        summary: "List the current user's bookings",
        headers: userHeadersSchema,
        response: { 200: z.array(bookingSchema) },
      },
    },
    async (request) => {
      const bookings = await app.bookings.listBookings(request.headers['x-user-id']);
      return bookings.map(toDto);
    },
  );

  app.get(
    '/bookings/:bookingId',
    {
      schema: {
        tags: ['bookings'],
        summary: 'Get one of the current user’s bookings',
        headers: userHeadersSchema,
        params: bookingParamsSchema,
        response: { 200: bookingSchema },
      },
    },
    async (request) => {
      const booking = await app.bookings.getBooking(
        request.params.bookingId,
        request.headers['x-user-id'],
      );
      if (!booking) throw notFound('Booking');
      return toDto(booking);
    },
  );
};
