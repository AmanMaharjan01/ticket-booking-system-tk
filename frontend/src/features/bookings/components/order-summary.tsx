import { formatUsd } from '@/lib/format';
import { type Tier, TIER_META } from '@/lib/tiers';

interface Line {
  tier: Tier;
  quantity: number;
  unitPriceCents: number;
}

/** Itemised lines and total; used at checkout and on the confirmation page. */
export function OrderSummary({ lines, totalCents }: { lines: Line[]; totalCents: number }) {
  return (
    <div>
      {lines.length === 0 ? (
        <p className="text-sm text-slate-500">No tickets selected yet.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {lines.map((line) => (
            <li key={line.tier} className="flex justify-between gap-4">
              <span>
                {line.quantity} × {TIER_META[line.tier].label}
              </span>
              <span className="tabular-nums">{formatUsd(line.quantity * line.unitPriceCents)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-between border-t border-slate-200 pt-4 font-semibold">
        <span>Total</span>
        <span className="tabular-nums" data-testid="order-total">
          {formatUsd(totalCents)}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500">All prices in USD.</p>
    </div>
  );
}
