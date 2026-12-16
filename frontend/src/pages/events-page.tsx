import { useQuery } from '@tanstack/react-query';

import { EmptyState, ErrorState, Skeleton } from '@/components/state';
import { eventsQuery } from '@/features/events/api';
import { EventCard } from '@/features/events/components/event-card';

export function EventsPage() {
  const { data: events, isPending, isError, refetch } = useQuery(eventsQuery());

  return (
    <section aria-labelledby="events-heading">
      <h1 id="events-heading" className="text-2xl font-bold tracking-tight">
        Upcoming concerts
      </h1>
      <p className="mt-1 text-slate-600">Pick an event to see seats and book tickets.</p>

      <div className="mt-6">
        {isPending ? (
          <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading events">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        ) : isError ? (
          <ErrorState message="We couldn’t load events." onRetry={() => void refetch()} />
        ) : events.length === 0 ? (
          <EmptyState title="No upcoming concerts">Check back soon.</EmptyState>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
