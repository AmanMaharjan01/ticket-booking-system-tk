import type { Booking } from '@/features/bookings/api';
import type { ConcertEvent } from '@/features/events/api';

/** Shared sample data for Storybook stories, MSW handlers and tests. */
export const sampleEvent: ConcertEvent = {
  id: '6b0d4f5e-1c2a-4f3b-9d8e-7a6b5c4d3e2f',
  name: 'Himalayan Echoes — Live in Kathmandu',
  venue: 'Dasarath Rangasala, Kathmandu',
  startsAt: '2027-01-15T13:15:00.000Z',
  tiers: [
    { tier: 'VIP', priceCents: 100_00, capacity: 50, available: 3 },
    { tier: 'FRONT_ROW', priceCents: 50_00, capacity: 150, available: 0 },
    { tier: 'GA', priceCents: 10_00, capacity: 1000, available: 812 },
  ],
};

export const secondEvent: ConcertEvent = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  name: 'Neon Skies World Tour',
  venue: 'Wembley Arena, London',
  startsAt: '2027-02-14T19:30:00.000Z',
  tiers: [
    { tier: 'VIP', priceCents: 100_00, capacity: 20, available: 0 },
    { tier: 'FRONT_ROW', priceCents: 50_00, capacity: 80, available: 0 },
    { tier: 'GA', priceCents: 10_00, capacity: 500, available: 0 },
  ],
};

export const sampleBooking: Booking = {
  id: '1ecee996-4c30-46a4-9f48-783d3f9060af',
  eventId: sampleEvent.id,
  status: 'CONFIRMED',
  items: [
    { tier: 'VIP', quantity: 1, unitPriceCents: 100_00 },
    { tier: 'GA', quantity: 2, unitPriceCents: 10_00 },
  ],
  totalCents: 120_00,
  tickets: [
    { id: 'a1000000-0000-4000-8000-000000000001', tier: 'VIP', seq: 7 },
    { id: 'a1000000-0000-4000-8000-000000000002', tier: 'GA', seq: 188 },
    { id: 'a1000000-0000-4000-8000-000000000003', tier: 'GA', seq: 189 },
  ],
  failureReason: null,
  holdExpiresAt: '2026-12-14T15:20:00.000Z',
  createdAt: '2026-12-14T15:15:00.000Z',
};
