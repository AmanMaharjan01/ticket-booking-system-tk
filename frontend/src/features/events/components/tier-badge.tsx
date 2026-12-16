import { type Tier, TIER_META } from '@/lib/tiers';
import { cn } from '@/lib/utils';

export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
        TIER_META[tier].accent,
        className,
      )}
    >
      {TIER_META[tier].label}
    </span>
  );
}
