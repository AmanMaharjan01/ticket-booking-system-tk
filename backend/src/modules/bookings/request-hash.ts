import { createHash } from 'node:crypto';

import { tierOrder } from '../../domain/tiers.js';
import type { CreateBookingBody } from './bookings.schemas.js';

/**
 * Fingerprint of a booking request, stored next to its idempotency key. Items are
 * sorted first so the same order written in a different sequence hashes the same.
 */
export function hashBookingRequest(body: CreateBookingBody): string {
  const canonical = {
    eventId: body.eventId,
    items: [...body.items]
      .sort((a, b) => tierOrder(a.tier) - tierOrder(b.tier))
      .map(({ tier, quantity }) => [tier, quantity]),
    paymentToken: body.paymentToken,
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
