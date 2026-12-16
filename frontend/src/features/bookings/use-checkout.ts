import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';

import { eventKeys, type TierAvailability } from '@/features/events/api';
import { ApiError } from '@/lib/api-client';
import { type Tier, TIERS } from '@/lib/tiers';

import { bookingKeys, createBooking, type PaymentToken } from './api';
import { describeBookingError } from './booking-errors';

export const MAX_PER_TIER = 10;

type Quantities = Record<Tier, number>;
const EMPTY: Quantities = { VIP: 0, FRONT_ROW: 0, GA: 0 };

const newKey = () => crypto.randomUUID();

/**
 * State and submission for buying tickets to one event.
 *
 * Idempotency: one key represents one purchase attempt.
 * - Changing the order makes it a different purchase, so it gets a new key.
 * - A definitive answer from the server (sold out, declined) ends the attempt: new key.
 * - A network error or 5xx is ambiguous (the booking may have gone through), so the
 *   key is KEPT: clicking "Book" again replays the same request, and the server either
 *   books it or returns the booking it already made. Never twice.
 */
export function useCheckout(eventId: string, tiers: TierAvailability[]) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [quantities, setQuantities] = useState<Quantities>(EMPTY);
  const [paymentToken, setPaymentToken] = useState<PaymentToken>('tok_success');
  const idempotencyKey = useRef(newKey());

  const mutation = useMutation({
    mutationFn: createBooking,
    onSuccess: (booking) => {
      idempotencyKey.current = newKey();
      queryClient.setQueryData(bookingKeys.detail(booking.id), booking);
      void queryClient.invalidateQueries({ queryKey: bookingKeys.all });
      void queryClient.invalidateQueries({ queryKey: eventKeys.all });
      // 202 PENDING: an identical earlier request is still paying; the booking page polls.
      if (booking.status === 'CONFIRMED') toast.success('Booking confirmed!');
      else toast.info('Finishing your booking…');
      void navigate(`/bookings/${booking.id}`);
    },
    onError: (error) => {
      if (!describeBookingError(error).retryable) idempotencyKey.current = newKey();
      // Sold out or released tickets: show the latest numbers straight away.
      if (error instanceof ApiError && error.code === 'INSUFFICIENT_INVENTORY') {
        void queryClient.invalidateQueries({ queryKey: eventKeys.detail(eventId) });
      }
    },
  });

  const { reset } = mutation;
  const editOrder = useCallback(
    (update: () => void) => {
      update();
      idempotencyKey.current = newKey();
      reset();
    },
    [reset],
  );

  const setQuantity = useCallback(
    (tier: Tier, quantity: number) =>
      editOrder(() => setQuantities((q) => ({ ...q, [tier]: quantity }))),
    [editOrder],
  );

  const choosePayment = useCallback(
    (token: PaymentToken) => editOrder(() => setPaymentToken(token)),
    [editOrder],
  );

  const lines = useMemo(
    () =>
      TIERS.flatMap((tier) => {
        const info = tiers.find((t) => t.tier === tier);
        const quantity = quantities[tier];
        return info && quantity > 0 ? [{ tier, quantity, unitPriceCents: info.priceCents }] : [];
      }),
    [quantities, tiers],
  );
  const totalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
  const ticketCount = lines.reduce((sum, l) => sum + l.quantity, 0);

  const submit = () => {
    // Ignore double clicks while a request is in flight (the button is disabled too).
    if (mutation.isPending || lines.length === 0) return;
    mutation.mutate({
      eventId,
      items: lines.map(({ tier, quantity }) => ({ tier, quantity })),
      paymentToken,
      idempotencyKey: idempotencyKey.current,
    });
  };

  return {
    quantities,
    setQuantity,
    paymentToken,
    choosePayment,
    lines,
    totalCents,
    ticketCount,
    submit,
    isSubmitting: mutation.isPending,
    error: mutation.error ? describeBookingError(mutation.error) : null,
  };
}
