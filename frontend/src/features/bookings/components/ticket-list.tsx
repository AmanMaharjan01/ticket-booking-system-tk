import { Ticket } from 'lucide-react';

import { TierBadge } from '@/features/events/components/tier-badge';
import { ticketLabel } from '@/lib/tiers';

import type { Booking } from '../api';

export function TicketList({ tickets }: { tickets: Booking['tickets'] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {tickets.map((t) => (
        <li
          key={t.id}
          className="flex items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2"
        >
          <span className="flex items-center gap-2 font-mono text-sm font-semibold">
            <Ticket aria-hidden className="size-4 text-slate-500" />
            {ticketLabel(t.tier, t.seq)}
          </span>
          <TierBadge tier={t.tier} />
        </li>
      ))}
    </ul>
  );
}
