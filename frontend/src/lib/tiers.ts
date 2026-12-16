export const TIERS = ['VIP', 'FRONT_ROW', 'GA'] as const;
export type Tier = (typeof TIERS)[number];

interface TierMeta {
  label: string;
  short: string;
  description: string;
  /** Tailwind classes for the tier's accent (badge, card border). */
  accent: string;
}

export const TIER_META: Record<Tier, TierMeta> = {
  VIP: {
    label: 'VIP',
    short: 'VIP',
    description: 'Best seats, lounge access and early entry',
    accent: 'bg-tier-vip/10 text-tier-vip ring-tier-vip/30',
  },
  FRONT_ROW: {
    label: 'Front Row',
    short: 'FR',
    description: 'Closest to the stage',
    accent: 'bg-tier-front-row/10 text-tier-front-row ring-tier-front-row/30',
  },
  GA: {
    label: 'General Admission',
    short: 'GA',
    description: 'Standing room on the main floor',
    accent: 'bg-tier-ga/10 text-tier-ga ring-tier-ga/30',
  },
};

/** Ticket label shown to users, e.g. "VIP-007". */
export function ticketLabel(tier: Tier, seq: number) {
  return `${TIER_META[tier].short}-${String(seq).padStart(3, '0')}`;
}
