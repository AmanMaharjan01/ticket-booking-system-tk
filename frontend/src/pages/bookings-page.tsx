import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';

import { EmptyState, ErrorState, Skeleton } from '@/components/state';
import { bookingsQuery } from '@/features/bookings/api';
import { BookingStatusBadge } from '@/features/bookings/components/booking-status-badge';
import { eventsQuery } from '@/features/events/api';
import { formatUsd } from '@/lib/format';
import { TIER_META } from '@/lib/tiers';

export function BookingsPage() {
  const { data: bookings, isPending, isError, refetch } = useQuery(bookingsQuery());
  // Event names for each row; usually already cached from the events page.
  const { data: events } = useQuery(eventsQuery());
  const eventName = (id: string) => events?.find((e) => e.id === id)?.name ?? 'Concert';

  return (
    <section aria-labelledby="bookings-heading">
      <h1 id="bookings-heading" className="text-2xl font-bold tracking-tight">
        My bookings
      </h1>

      <div className="mt-6">
        {isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading bookings">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : isError ? (
          <ErrorState message="We couldn’t load your bookings." onRetry={() => void refetch()} />
        ) : bookings.length === 0 ? (
          <EmptyState title="No bookings yet">
            <Link to="/" className="font-medium text-indigo-600 hover:underline">
              Find a concert
            </Link>
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {bookings.map((b) => (
              <li key={b.id}>
                <Link
                  to={`/bookings/${b.id}`}
                  className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-indigo-600"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-semibold">{eventName(b.eventId)}</span>
                      <BookingStatusBadge status={b.status} />
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {b.items.map((i) => `${i.quantity} × ${TIER_META[i.tier].label}`).join(', ')}
                      {' · '}
                      <time dateTime={b.createdAt}>
                        {new Date(b.createdAt).toLocaleDateString(undefined, {
                          dateStyle: 'medium',
                        })}
                      </time>
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatUsd(b.totalCents)}</span>
                  <ChevronRight aria-hidden className="size-5 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
