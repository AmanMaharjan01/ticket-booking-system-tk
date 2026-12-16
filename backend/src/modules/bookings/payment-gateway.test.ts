import { describe, expect, it } from 'vitest';

import { createSimulatedGateway } from './payment-gateway.js';

const fast = { latencyMs: [0, 0] as [number, number] };

describe('simulated payment gateway', () => {
  it('declines the tok_declined test token', async () => {
    const gateway = createSimulatedGateway(fast);
    await expect(
      gateway.charge({ idempotencyKey: 'k1', amountCents: 1000, token: 'tok_declined' }),
    ).resolves.toEqual({ ok: false, reason: 'CARD_DECLINED' });
  });

  it('returns the same result for a repeated idempotency key', async () => {
    const gateway = createSimulatedGateway({ ...fast, failureRate: 0.5 });
    const first = await gateway.charge({
      idempotencyKey: 'k2',
      amountCents: 1,
      token: 'tok_success',
    });
    for (let i = 0; i < 10; i++) {
      await expect(
        gateway.charge({ idempotencyKey: 'k2', amountCents: 1, token: 'tok_success' }),
      ).resolves.toEqual(first);
    }
  });
});
