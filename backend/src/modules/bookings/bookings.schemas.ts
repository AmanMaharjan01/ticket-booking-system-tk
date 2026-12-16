import { z } from 'zod';

import { tierSchema } from '../events/events.schemas.js';

export const MAX_TICKETS_PER_TIER = 10;

export const PAYMENT_TOKENS = ['tok_success', 'tok_declined'] as const;

export const bookingItemSchema = z.object({
  tier: tierSchema,
  quantity: z.number().int().min(1).max(MAX_TICKETS_PER_TIER),
});

export const createBookingBodySchema = z.object({
  eventId: z.uuid(),
  items: z
    .array(bookingItemSchema)
    .min(1)
    .max(3)
    .refine((items) => new Set(items.map((i) => i.tier)).size === items.length, {
      error: 'Each tier may appear only once',
    }),
  /**
   * Simulated card token, in the style of payment-provider test cards:
   * `tok_success` always succeeds, `tok_declined` is always declined.
   */
  paymentToken: z.enum(PAYMENT_TOKENS).default('tok_success'),
});

/** Mocked identity: the assignment needs no auth, so the client sends a user id header. */
export const userHeadersSchema = z.object({
  'x-user-id': z.string().trim().min(1).max(64),
});

export const createBookingHeadersSchema = userHeadersSchema.extend({
  /** Client-generated (UUID recommended); reuse it when retrying the same purchase. */
  'idempotency-key': z.string().trim().min(8).max(128),
});

export const bookingStatusSchema = z.enum(['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED']);

export const bookingSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  status: bookingStatusSchema,
  items: z.array(bookingItemSchema.extend({ unitPriceCents: z.number().int() })),
  totalCents: z.number().int(),
  tickets: z.array(z.object({ id: z.uuid(), tier: tierSchema, seq: z.number().int() })),
  failureReason: z.string().nullable(),
  holdExpiresAt: z.iso.datetime({ offset: true }),
  createdAt: z.iso.datetime({ offset: true }),
});

export const bookingParamsSchema = z.object({ bookingId: z.uuid() });

export type CreateBookingBody = z.infer<typeof createBookingBodySchema>;
export type BookingItem = z.infer<typeof bookingItemSchema>;
export type BookingDto = z.infer<typeof bookingSchema>;
export type BookingStatus = z.infer<typeof bookingStatusSchema>;
