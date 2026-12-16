export const TIERS = ['VIP', 'FRONT_ROW', 'GA'] as const;
export type Tier = (typeof TIERS)[number];

/**
 * Default catalogue prices in cents (VIP $100, Front Row $50, GA $10). These seed
 * `ticket_tiers`; at booking time the price is always read from the database, never
 * trusted from the client.
 */
export const DEFAULT_TIER_PRICES_CENTS: Record<Tier, number> = {
  VIP: 100_00,
  FRONT_ROW: 50_00,
  GA: 10_00,
};

/** Fixed order used whenever rows of several tiers are locked, so locks never deadlock. */
export const tierOrder = (tier: Tier) => TIERS.indexOf(tier);
