import { ApiError } from '@/lib/api-client';
import { type Tier, TIER_META, TIERS } from '@/lib/tiers';

export interface BookingErrorView {
  title: string;
  description: string;
  /** True when sending the very same request again is the right move. */
  retryable: boolean;
}

function isTier(value: unknown): value is Tier {
  return typeof value === 'string' && (TIERS as readonly string[]).includes(value);
}

/** Turn an API error from POST /bookings into something a buyer can act on. */
export function describeBookingError(error: unknown): BookingErrorView {
  if (!(error instanceof ApiError)) {
    return { title: 'Something went wrong', description: 'Please try again.', retryable: true };
  }

  switch (error.code) {
    case 'INSUFFICIENT_INVENTORY': {
      const { tier, available } = error.details ?? {};
      const label = isTier(tier) ? TIER_META[tier].label : 'these';
      return {
        title: 'Not enough tickets left',
        description:
          typeof available === 'number' && available > 0
            ? `Only ${available} ${label} ticket${available === 1 ? '' : 's'} left. Lower the quantity and try again.`
            : `${label} tickets just sold out. Try another tier.`,
        retryable: false,
      };
    }
    case 'PAYMENT_FAILED':
      return {
        title: 'Payment declined',
        description: 'Your card was not charged and the tickets were released. Try another card.',
        retryable: false,
      };
    case 'BOOKING_EXPIRED':
      return {
        title: 'Your hold expired',
        description: 'Payment took too long and the tickets were released. Please try again.',
        retryable: false,
      };
    case 'TIER_NOT_OFFERED':
      return { title: 'Tier unavailable', description: error.message, retryable: false };
  }

  if (error.status === 429) {
    return {
      title: 'Too many attempts',
      description: 'Please wait a moment before trying again.',
      retryable: true,
    };
  }

  if (error.isNetworkError || (error.status !== null && error.status >= 500)) {
    return {
      title: 'We couldn’t confirm your booking',
      description:
        'The connection failed before we heard back. Retrying is safe: you will not be booked or charged twice.',
      retryable: true,
    };
  }

  return { title: 'Booking failed', description: error.message, retryable: false };
}
