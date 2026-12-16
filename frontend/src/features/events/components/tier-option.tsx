import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { formatUsd } from '@/lib/format';
import { TIER_META } from '@/lib/tiers';
import { cn } from '@/lib/utils';

import type { TierAvailability } from '../api';
import { TierBadge } from './tier-badge';

interface TierOptionProps {
  tier: TierAvailability;
  quantity: number;
  onQuantityChange: (quantity: number) => void;
  /** Per-order cap; the stepper also never goes above what is in stock. */
  maxPerOrder: number;
  disabled?: boolean;
}

/** "Low stock" threshold for the urgency hint. */
const LOW_STOCK = 10;

export function TierOption({
  tier,
  quantity,
  onQuantityChange,
  maxPerOrder,
  disabled = false,
}: TierOptionProps) {
  const meta = TIER_META[tier.tier];
  const soldOut = tier.available === 0;
  const max = Math.min(maxPerOrder, tier.available);

  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-4 rounded-xl border bg-white p-4 sm:flex-nowrap',
        quantity > 0 ? 'border-indigo-300 ring-1 ring-indigo-300' : 'border-slate-200',
        soldOut && 'bg-slate-50',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <TierBadge tier={tier.tier} />
          <span className="font-semibold tabular-nums">{formatUsd(tier.priceCents)}</span>
        </div>
        <p className="mt-1 text-sm text-slate-600">{meta.description}</p>
        <p
          className={cn(
            'mt-1 text-xs font-medium tabular-nums',
            soldOut
              ? 'text-slate-500'
              : tier.available <= LOW_STOCK
                ? 'text-amber-700'
                : 'text-emerald-700',
          )}
        >
          {soldOut
            ? 'Sold out'
            : tier.available <= LOW_STOCK
              ? `Only ${tier.available} left`
              : `${tier.available.toLocaleString()} of ${tier.capacity.toLocaleString()} available`}
        </p>
      </div>
      <QuantityStepper
        label={meta.label}
        value={quantity}
        onChange={onQuantityChange}
        max={max}
        disabled={disabled || soldOut}
      />
    </li>
  );
}
