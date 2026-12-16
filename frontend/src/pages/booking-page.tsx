import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Link, useParams } from 'react-router';

import { ErrorState, Skeleton } from '@/components/state';
import { bookingQuery } from '@/features/bookings/api';
import { BookingStatusBadge } from '@/features/bookings/components/booking-status-badge';
import { OrderSummary } from '@/features/bookings/components/order-summary';
import { TicketList } from '@/features/bookings/components/ticket-list';
import { eventQuery } from '@/features/events/api';
import { ApiError } from '@/lib/api-client';
import { formatEventDate } from '@/lib/format';

export function BookingPage() {
  const { bookingId = '' } = useParams();
  const { data: booking, isPending, error, refetch } = useQuery(bookingQuery(bookingId));
  const { data: event } = useQuery({
    ...eventQuery(booking?.eventId ?? ''),
    enabled: Boolean(booking),
    refetchInterval: false,
  });

  if (isPending) {
    return (
      <div className="mx-auto max-w-2xl space-y-4" aria-busy="true" aria-label="Loading booking">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (error) {
    const notFound = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <ErrorState
        title={notFound ? 'Booking not found' : 'We couldn’t load this booking'}
        {...(!notFound && { onRetry: () => void refetch() })}
      />
    );
  }

  const confirmed = booking.status === 'CONFIRMED';

  return (
    <article className="mx-auto max-w-2xl">
      <header className="text-center">
        {confirmed ? (
          <CheckCircle2 aria-hidden className="mx-auto size-12 text-emerald-600" />
        ) : booking.status === 'PENDING' ? (
          <Loader2 aria-hidden className="mx-auto size-12 animate-spin text-amber-600" />
        ) : null}
        <h1 className="mt-3 text-2xl font-bold tracking-tight">
          {confirmed
            ? 'You’re going!'
            : booking.status === 'PENDING'
              ? 'Finishing your booking…'
              : 'Booking not completed'}
        </h1>
        {event && (
          <p className="mt-2 text-slate-600">
            {event.name} · <time dateTime={event.startsAt}>{formatEventDate(event.startsAt)}</time>
          </p>
        )}
      </header>

      <div className="mt-8 space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-slate-500">
            Booking <span className="font-mono text-slate-900">{booking.id.slice(0, 8)}</span>
          </span>
          <BookingStatusBadge status={booking.status} />
        </div>

        {booking.tickets.length > 0 && (
          <section aria-labelledby="tickets-heading">
            <h2 id="tickets-heading" className="mb-3 font-semibold">
              Your tickets
            </h2>
            <TicketList tickets={booking.tickets} />
          </section>
        )}

        {booking.failureReason && (
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            No payment was taken and the tickets were released ({booking.failureReason}).
          </p>
        )}

        <section aria-labelledby="payment-heading">
          <h2 id="payment-heading" className="mb-3 font-semibold">
            Payment
          </h2>
          <OrderSummary lines={booking.items} totalCents={booking.totalCents} />
        </section>
      </div>

      <div className="mt-6 flex justify-center gap-4 text-sm font-medium">
        <Link to="/bookings" className="text-indigo-600 hover:underline">
          My bookings
        </Link>
        <Link to="/" className="text-indigo-600 hover:underline">
          Browse events
        </Link>
      </div>
    </article>
  );
}
