import { describe, expect, it } from 'vitest';

import { hashBookingRequest } from './request-hash.js';

const eventId = '7f1c0f8e-4b0a-4c55-9a59-3c1c2a0b9d11';

describe('hashBookingRequest', () => {
  it('ignores the order of items', () => {
    const a = hashBookingRequest({
      eventId,
      paymentToken: 'tok_success',
      items: [
        { tier: 'VIP', quantity: 1 },
        { tier: 'GA', quantity: 2 },
      ],
    });
    const b = hashBookingRequest({
      eventId,
      paymentToken: 'tok_success',
      items: [
        { tier: 'GA', quantity: 2 },
        { tier: 'VIP', quantity: 1 },
      ],
    });
    expect(a).toBe(b);
  });

  it('changes when the quantity changes', () => {
    const base = { eventId, paymentToken: 'tok_success' as const };
    expect(hashBookingRequest({ ...base, items: [{ tier: 'GA', quantity: 1 }] })).not.toBe(
      hashBookingRequest({ ...base, items: [{ tier: 'GA', quantity: 2 }] }),
    );
  });
});
