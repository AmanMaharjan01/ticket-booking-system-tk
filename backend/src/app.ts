import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyServerOptions } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import type { Env } from './config/env.js';
import type { Pool } from './db/pool.js';
import { bookingsRoutes } from './modules/bookings/bookings.routes.js';
import { type BookingService, createBookingService } from './modules/bookings/bookings.service.js';
import { createSimulatedGateway, type PaymentGateway } from './modules/bookings/payment-gateway.js';
import { eventsRoutes } from './modules/events/events.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { registerErrorHandler } from './plugins/error-handler.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Pool;
    bookings: BookingService;
  }
}

export interface AppOptions {
  env: Env;
  db: Pool;
  /** Override the payment provider (tests use a deterministic, instant one). */
  payments?: PaymentGateway;
  logger?: FastifyServerOptions['logger'];
}

/** Build the app without listening, so tests can use `app.inject()` against it. */
export async function buildApp({ env, db, payments, logger = false }: AppOptions) {
  const app = Fastify({
    logger,
    // Behind a load balancer: trust X-Forwarded-For so rate limits apply per real client.
    trustProxy: true,
    genReqId: () => crypto.randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);

  app.decorate('db', db);
  app.decorate(
    'bookings',
    createBookingService({
      db,
      payments: payments ?? createSimulatedGateway({ failureRate: env.PAYMENT_FAILURE_RATE }),
      holdTtlSeconds: env.HOLD_TTL_SECONDS,
      log: app.log,
    }),
  );

  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    allowedHeaders: ['content-type', 'idempotency-key', 'x-user-id'],
    exposedHeaders: ['idempotent-replayed', 'x-request-id'],
  });

  // In-memory per-instance limit. With many instances this would use a shared Redis
  // store (or be enforced at the API gateway / CDN edge) so limits are global.
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_PER_MINUTE,
    timeWindow: '1 minute',
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  await app.register(swagger, {
    openapi: {
      info: { title: 'Ticket Booking API', version: '1.0.0' },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  await app.register(
    async (api) => {
      await api.register(healthRoutes);
      await api.register(eventsRoutes);
      await api.register(bookingsRoutes, {
        bookingRateLimitPerMinute: env.BOOKING_RATE_LIMIT_PER_MINUTE,
      });
    },
    { prefix: '/api' },
  );

  return app;
}
