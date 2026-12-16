import { DEFAULT_TIER_PRICES_CENTS, type Tier } from '../domain/tiers.js';
import type { Pool } from './pool.js';
import { withTransaction } from './transaction.js';

export interface NewEvent {
  name: string;
  venue: string;
  startsAt: Date;
  capacities: Record<Tier, number>;
  prices?: Partial<Record<Tier, number>>;
}

/** Create an event, its tiers, and one `tickets` row per seat. Returns the event id. */
export async function createEvent(pool: Pool, event: NewEvent): Promise<string> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'INSERT INTO events (name, venue, starts_at) VALUES ($1, $2, $3) RETURNING id',
      [event.name, event.venue, event.startsAt],
    );
    const eventId = rows[0]?.id;
    if (!eventId) throw new Error('Failed to insert event');

    for (const [tier, capacity] of Object.entries(event.capacities) as [Tier, number][]) {
      const price = event.prices?.[tier] ?? DEFAULT_TIER_PRICES_CENTS[tier];
      await client.query(
        'INSERT INTO ticket_tiers (event_id, tier, price_cents, capacity) VALUES ($1, $2, $3, $4)',
        [eventId, tier, price, capacity],
      );
      await client.query(
        `INSERT INTO tickets (event_id, tier, seq)
         SELECT $1, $2, gs FROM generate_series(1, $3::int) AS gs`,
        [eventId, tier, capacity],
      );
    }
    return eventId;
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEMO_EVENTS: NewEvent[] = [
  {
    name: 'Himalayan Echoes — Live in Kathmandu',
    venue: 'Dasarath Rangasala, Kathmandu',
    startsAt: new Date(Date.now() + 30 * DAY_MS),
    capacities: { VIP: 50, FRONT_ROW: 150, GA: 1000 },
  },
  {
    name: 'Neon Skies World Tour',
    venue: 'Wembley Arena, London',
    startsAt: new Date(Date.now() + 60 * DAY_MS),
    capacities: { VIP: 20, FRONT_ROW: 80, GA: 500 },
  },
];

/** Insert the demo catalogue once. Safe to run repeatedly. */
export async function seedDemoData(pool: Pool): Promise<{ created: number }> {
  const { rows } = await pool.query<{ count: string }>('SELECT count(*) FROM events');
  if (Number(rows[0]?.count ?? 0) > 0) return { created: 0 };

  for (const event of DEMO_EVENTS) await createEvent(pool, event);
  return { created: DEMO_EVENTS.length };
}
