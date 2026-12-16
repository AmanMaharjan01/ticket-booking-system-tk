import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, CreditCard, MapPin } from 'lucide-react';
import { Link, useParams } from 'react-router';

import { ErrorState, Skeleton } from '@/components/state';
import { Button } from '@/components/ui/button';
import type { PaymentToken } from '@/features/bookings/api';
import { OrderSummary } from '@/features/bookings/components/order-summary';
import { MAX_PER_TIER, useCheckout } from '@/features/bookings/use-checkout';
import { type ConcertEvent, eventQuery } from '@/features/events/api';
import { TierOption } from '@/features/events/components/tier-option';
import { ApiError } from '@/lib/api-client';
import { formatEventDate, formatUsd } from '@/lib/format';

export function EventPage() {
  const { eventId = '' } = useParams();
  const { data: event, isPending, error, refetch } = useQuery(eventQuery(eventId));

  if (isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading event">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error) {
    const notFound = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <ErrorState
        title={notFound ? 'Event not found' : 'We couldn’t load this event'}
        {...(!notFound && { onRetry: () => void refetch() })}
      />
    );
  }

  return <Checkout event={event} />;
}

const PAYMENT_OPTIONS: { token: PaymentToken; label: string; hint: string }[] = [
  { token: 'tok_success', label: 'Test card •••• 4242', hint: 'Payment succeeds' },
  { token: 'tok_declined', label: 'Test card •••• 0002', hint: 'Payment is declined' },
];

function Checkout({ event }: { event: ConcertEvent }) {
  const checkout = useCheckout(event.id, event.tiers);
  const soldOut = event.tiers.every((t) => t.available === 0);

  return (
    <div>
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft aria-hidden className="size-4" /> All events
      </Link>

      <header className="mt-4">
        <h1 className="text-2xl font-bold tracking-tight">{event.name}</h1>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays aria-hidden className="size-4" />
            <time dateTime={event.startsAt}>{formatEventDate(event.startsAt)}</time>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MapPin aria-hidden className="size-4" />
            {event.venue}
          </span>
        </div>
      </header>

      <form
        className="mt-8 grid gap-8 lg:grid-cols-[1fr_340px]"
        onSubmit={(e) => {
          e.preventDefault();
          checkout.submit();
        }}
      >
        <section aria-labelledby="tiers-heading">
          <h2 id="tiers-heading" className="text-lg font-semibold">
            Choose tickets
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Up to {MAX_PER_TIER} per tier. Availability updates live.
          </p>
          <ul className="mt-4 space-y-3">
            {event.tiers.map((tier) => (
              <TierOption
                key={tier.tier}
                tier={tier}
                quantity={checkout.quantities[tier.tier]}
                onQuantityChange={(q) => checkout.setQuantity(tier.tier, q)}
                maxPerOrder={MAX_PER_TIER}
                disabled={checkout.isSubmitting}
              />
            ))}
          </ul>
        </section>

        <aside
          aria-labelledby="summary-heading"
          className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-6"
        >
          <h2 id="summary-heading" className="text-lg font-semibold">
            Order summary
          </h2>
          <div className="mt-4">
            <OrderSummary lines={checkout.lines} totalCents={checkout.totalCents} />
          </div>

          <fieldset className="mt-6" disabled={checkout.isSubmitting}>
            <legend className="flex items-center gap-1.5 text-sm font-semibold">
              <CreditCard aria-hidden className="size-4" /> Payment (simulated)
            </legend>
            <div className="mt-2 space-y-2">
              {PAYMENT_OPTIONS.map((option) => (
                <div
                  key={option.token}
                  className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm has-checked:border-indigo-400 has-checked:bg-indigo-50"
                >
                  <input
                    id={`payment-${option.token}`}
                    type="radio"
                    name="payment"
                    value={option.token}
                    checked={checkout.paymentToken === option.token}
                    onChange={() => checkout.choosePayment(option.token)}
                    aria-describedby={`payment-${option.token}-hint`}
                    className="mt-0.5 accent-indigo-600"
                  />
                  <div>
                    <label
                      htmlFor={`payment-${option.token}`}
                      className="cursor-pointer font-medium"
                    >
                      {option.label}
                    </label>
                    <p id={`payment-${option.token}-hint`} className="text-slate-500">
                      {option.hint}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </fieldset>

          {checkout.error && (
            <div role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              <p className="font-semibold">{checkout.error.title}</p>
              <p className="mt-0.5">{checkout.error.description}</p>
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="mt-5 w-full"
            loading={checkout.isSubmitting}
            disabled={checkout.ticketCount === 0 || soldOut}
          >
            {checkout.isSubmitting
              ? 'Booking…'
              : checkout.error?.retryable
                ? 'Retry booking'
                : checkout.ticketCount === 0
                  ? 'Select tickets'
                  : `Book ${checkout.ticketCount} ticket${checkout.ticketCount === 1 ? '' : 's'} · ${formatUsd(checkout.totalCents)}`}
          </Button>
        </aside>
      </form>
    </div>
  );
}
