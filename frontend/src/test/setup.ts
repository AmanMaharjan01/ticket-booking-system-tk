import '@testing-library/jest-dom/vitest';

import { cleanup, configure } from '@testing-library/react';

import { resetMockDb } from '@/mocks/handlers';
import { server } from '@/mocks/server';

configure({ asyncUtilTimeout: 5_000 });

beforeAll(async () => {
  // Fail tests on any request that has no MSW handler, so nothing hits a real network.
  server.listen({ onUnhandledFrame: 'error' });
  // Routes are lazy-loaded. Load the page modules once up front, so the first test in a
  // file doesn't spend its timeout on a cold import (flaky on a busy machine).
  await Promise.all([
    import('@/pages/events-page'),
    import('@/pages/event-page'),
    import('@/pages/booking-page'),
    import('@/pages/bookings-page'),
    import('@/pages/not-found-page'),
  ]);
}, 30_000);
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
  cleanup();
});
afterAll(() => server.close());
