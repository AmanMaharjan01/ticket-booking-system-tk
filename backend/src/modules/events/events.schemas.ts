import { z } from 'zod';

import { TIERS } from '../../domain/tiers.js';

export const tierSchema = z.enum(TIERS);

export const tierAvailabilitySchema = z.object({
  tier: tierSchema,
  priceCents: z.number().int(),
  capacity: z.number().int(),
  available: z.number().int(),
});

export const eventSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  venue: z.string(),
  startsAt: z.iso.datetime({ offset: true }),
  tiers: z.array(tierAvailabilitySchema),
});

export const eventParamsSchema = z.object({ eventId: z.uuid() });

export type EventDto = z.infer<typeof eventSchema>;
