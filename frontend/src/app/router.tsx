import { createBrowserRouter, type RouteObject } from 'react-router';

import { RouteError } from '@/components/route-error';

import { RootLayout } from './root-layout';

/**
 * Every page is lazy-loaded: React Router fetches its chunk only when the route is
 * visited, so the first load ships just the shell. `RootLayout` wraps the outlet in
 * <Suspense>, and `RouteError` catches failed chunk loads.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('@/pages/events-page')).EventsPage }),
      },
      {
        path: 'events/:eventId',
        lazy: async () => ({ Component: (await import('@/pages/event-page')).EventPage }),
      },
      {
        path: 'bookings',
        lazy: async () => ({ Component: (await import('@/pages/bookings-page')).BookingsPage }),
      },
      {
        path: 'bookings/:bookingId',
        lazy: async () => ({ Component: (await import('@/pages/booking-page')).BookingPage }),
      },
      {
        path: '*',
        lazy: async () => ({ Component: (await import('@/pages/not-found-page')).NotFoundPage }),
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
