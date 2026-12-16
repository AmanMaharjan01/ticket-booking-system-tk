import { CalendarDays, MapPin } from 'lucide-react';
import { Link } from 'react-router';

import { formatEventDate, formatUsd } from '@/lib/format';
import { TIER_META } from '@/lib/tiers';
import { cn } from '@/lib/utils';

import type { ConcertEvent } from '../api';

export function EventCard({ event }: { event: ConcertEvent }) {
  const totalAvailable = event.tiers.reduce((sum, t) => sum + t.available, 0);
  const soldOut = totalAvailable === 0;
  const fromPrice = Math.min(...event.tiers.map((t) => t.priceCents));

  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-lg font-semibold">{event.name}</h2>
        {soldOut && (
          <span className="shrink-0 rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white">
            Sold out
          </span>
        )}
      </div>

      <dl className="mt-3 space-y-1.5 text-sm text-slate-600">
        <div className="flex items-center gap-2">
          <dt className="sr-only">Date</dt>
          <CalendarDays aria-hidden className="size-4 shrink-0" />
          <dd>
            <time dateTime={event.startsAt}>{formatEventDate(event.startsAt)}</time>
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <dt className="sr-only">Venue</dt>
          <MapPin aria-hidden className="size-4 shrink-0" />
          <dd>{event.venue}</dd>
        </div>
      </dl>

      <ul aria-label="Tickets left per tier" className="mt-4 grid grid-cols-3 gap-2 text-center">
        {event.tiers.map((t) => (
          <li key={t.tier} className="rounded-lg bg-slate-50 px-2 py-2">
            <div className="text-xs font-medium text-slate-600">{TIER_META[t.tier].label}</div>
            <div
              className={cn(
                'text-sm font-semibold tabular-nums',
                t.available === 0 && 'text-slate-500',
              )}
            >
              {t.available === 0 ? 'Sold out' : `${t.available.toLocaleString()} left`}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-5 flex items-center justify-between">
        <span className="text-sm text-slate-600">
          From <span className="font-semibold text-slate-900">{formatUsd(fromPrice)}</span>
        </span>
        <Link
          to={`/events/${event.id}`}
          // Every card has the same button text; the label says which event it opens.
          aria-label={`${soldOut ? 'View event' : 'Get tickets'} for ${event.name}`}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          {soldOut ? 'View event' : 'Get tickets'}
        </Link>
      </div>
    </article>
  );
}
