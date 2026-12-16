import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

import { apiClient } from '@/lib/api-client';
import { TIERS } from '@/lib/tiers';

/*
 * Mirrors the backend's response schemas. Responses are parsed at runtime, so a
 * contract change shows up as a clear error here instead of `undefined` deep in the UI.
 */
export const tierAvailabilitySchema = z.object({
  tier: z.enum(TIERS),
  priceCents: z.number().int(),
  capacity: z.number().int(),
  available: z.number().int(),
});

export const eventSchema = z.object({
  id: z.string(),
  name: z.string(),
  venue: z.string(),
  startsAt: z.string(),
  tiers: z.array(tierAvailabilitySchema),
});

export type TierAvailability = z.infer<typeof tierAvailabilitySchema>;
export type ConcertEvent = z.infer<typeof eventSchema>;

export const eventKeys = {
  all: ['events'] as const,
  detail: (eventId: string) => ['events', eventId] as const,
};

export const eventsQuery = () =>
  queryOptions({
    queryKey: eventKeys.all,
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<unknown>('/events', { signal });
      return z.array(eventSchema).parse(data);
    },
  });

export const eventQuery = (eventId: string) =>
  queryOptions({
    queryKey: eventKeys.detail(eventId),
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<unknown>(`/events/${eventId}`, { signal });
      return eventSchema.parse(data);
    },
    // Availability changes as others buy: keep it fresh while the page is open.
    refetchInterval: 5_000,
  });
