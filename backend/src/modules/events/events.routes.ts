import { type FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { notFound } from '../../lib/errors.js';
import { findEvent, listEvents } from './events.repository.js';
import { eventParamsSchema, eventSchema } from './events.schemas.js';

/*
 * Short shared caching: a CDN can absorb the read traffic of 50k concurrent users
 * browsing, while counts stay at most a couple of seconds stale.
 */
const CACHE_CONTROL = 'public, max-age=2, stale-while-revalidate=10';

export const eventsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/events',
    {
      schema: {
        tags: ['events'],
        summary: 'List events with live availability per tier',
        response: { 200: z.array(eventSchema) },
      },
    },
    async (_request, reply) => {
      reply.header('cache-control', CACHE_CONTROL);
      return listEvents(app.db);
    },
  );

  app.get(
    '/events/:eventId',
    {
      schema: {
        tags: ['events'],
        summary: 'Get one event with live availability per tier',
        params: eventParamsSchema,
        response: { 200: eventSchema },
      },
    },
    async (request, reply) => {
      const event = await findEvent(app.db, request.params.eventId);
      if (!event) throw notFound('Event');
      reply.header('cache-control', CACHE_CONTROL);
      return event;
    },
  );
};
