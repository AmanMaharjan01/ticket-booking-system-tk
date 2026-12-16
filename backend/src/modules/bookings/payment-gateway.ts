export interface ChargeRequest {
  /**
   * Sent to the provider as its idempotency key (we use the booking id), so if we
   * retry a charge after a timeout the customer is still charged at most once.
   */
  idempotencyKey: string;
  amountCents: number;
  token: string;
}

export type ChargeResult =
  { ok: true; paymentId: string } | { ok: false; reason: 'CARD_DECLINED' | 'PROCESSOR_ERROR' };

export interface PaymentGateway {
  charge(request: ChargeRequest): Promise<ChargeResult>;
}

interface SimulatedGatewayOptions {
  /** Probability (0..1) that an otherwise valid charge fails, to exercise failure paths. */
  failureRate?: number;
  /** Simulated provider latency range in ms. */
  latencyMs?: [min: number, max: number];
}

/**
 * Stand-in for a real provider (no real payments, per the brief). Behaves like a
 * provider's test mode: `tok_declined` is always declined, anything else succeeds,
 * subject to an optional random failure rate.
 */
export function createSimulatedGateway({
  failureRate = 0,
  latencyMs = [30, 120],
}: SimulatedGatewayOptions = {}): PaymentGateway {
  const charged = new Map<string, ChargeResult>();

  return {
    async charge({ idempotencyKey, token }) {
      const previous = charged.get(idempotencyKey);
      if (previous) return previous; // provider-side idempotency

      const [min, max] = latencyMs;
      await new Promise((resolve) => setTimeout(resolve, min + Math.random() * (max - min)));

      let result: ChargeResult;
      if (token === 'tok_declined') result = { ok: false, reason: 'CARD_DECLINED' };
      else if (Math.random() < failureRate) result = { ok: false, reason: 'PROCESSOR_ERROR' };
      else result = { ok: true, paymentId: `pay_${crypto.randomUUID()}` };

      charged.set(idempotencyKey, result);
      return result;
    },
  };
}
