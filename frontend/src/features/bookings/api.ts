import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

import { apiClient } from '@/lib/api-client';
import { TIERS } from '@/lib/tiers';

export const PAYMENT_TOKENS = ['tok_success', 'tok_declined'] as const;
export type PaymentToken = (typeof PAYMENT_TOKENS)[number];

export const bookingSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  status: z.enum(['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED']),
  items: z.array(
    z.object({ tier: z.enum(TIERS), quantity: z.number().int(), unitPriceCents: z.number().int() }),
  ),
  totalCents: z.number().int(),
  tickets: z.array(z.object({ id: z.string(), tier: z.enum(TIERS), seq: z.number().int() })),
  failureReason: z.string().nullable(),
  holdExpiresAt: z.string(),
  createdAt: z.string(),
});

export type Booking = z.infer<typeof bookingSchema>;
export type BookingStatus = Booking['status'];

export interface CreateBookingRequest {
  eventId: string;
  items: { tier: (typeof TIERS)[number]; quantity: number }[];
  paymentToken: PaymentToken;
  /** Same key for retries of the same purchase; the server books it at most once. */
  idempotencyKey: string;
}

export async function createBooking({ idempotencyKey, ...body }: CreateBookingRequest) {
  const { data } = await apiClient.post<unknown>('/bookings', body, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return bookingSchema.parse(data);
}

export const bookingKeys = {
  all: ['bookings'] as const,
  detail: (bookingId: string) => ['bookings', bookingId] as const,
};

export const bookingsQuery = () =>
  queryOptions({
    queryKey: bookingKeys.all,
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<unknown>('/bookings', { signal });
      return z.array(bookingSchema).parse(data);
    },
  });

export const bookingQuery = (bookingId: string) =>
  queryOptions({
    queryKey: bookingKeys.detail(bookingId),
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<unknown>(`/bookings/${bookingId}`, { signal });
      return bookingSchema.parse(data);
    },
    // A PENDING booking (another tab's identical request still paying) settles in
    // well under a second; poll until it does.
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' ? 1_000 : false),
  });
