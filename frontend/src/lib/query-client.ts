import { QueryClient } from '@tanstack/react-query';

import { ApiError } from './api-client';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: true,
        // Retry network/5xx errors, but never 4xx: those won't fix themselves.
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status !== null && error.status < 500) {
            return false;
          }
          return failureCount < 2;
        },
      },
      mutations: {
        // Bookings are not blindly retried; retries must reuse the same idempotency key.
        retry: false,
      },
    },
  });
}
