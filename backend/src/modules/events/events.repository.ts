import type { Pool } from '../../db/pool.js';
import { type Tier, tierOrder } from '../../domain/tiers.js';
import type { EventDto } from './events.schemas.js';

interface Row {
  id: string;
  name: string;
  venue: string;
  starts_at: Date;
  tier: Tier;
  price_cents: number;
  capacity: number;
  available: number;
}

/*
 * Availability is counted straight from the AVAILABLE tickets (served by the partial
 * index `tickets_available_idx`), so it can never drift from the real inventory.
 * At high read volume this is fronted by a short-TTL cache / CDN (see README): a
 * slightly stale count is harmless because the booking path re-checks under lock.
 */
const SELECT_EVENTS = `
  SELECT e.id, e.name, e.venue, e.starts_at,
         tt.tier, tt.price_cents, tt.capacity,
         (SELECT count(*)::int FROM tickets t
           WHERE t.event_id = tt.event_id AND t.tier = tt.tier AND t.status = 'AVAILABLE'
         ) AS available
  FROM events e
  JOIN ticket_tiers tt ON tt.event_id = e.id`;

function toEvents(rows: Row[]): EventDto[] {
  const byId = new Map<string, EventDto>();
  for (const row of rows) {
    let event = byId.get(row.id);
    if (!event) {
      event = {
        id: row.id,
        name: row.name,
        venue: row.venue,
        startsAt: row.starts_at.toISOString(),
        tiers: [],
      };
      byId.set(row.id, event);
    }
    event.tiers.push({
      tier: row.tier,
      priceCents: row.price_cents,
      capacity: row.capacity,
      available: row.available,
    });
  }
  for (const event of byId.values()) {
    event.tiers.sort((a, b) => tierOrder(a.tier) - tierOrder(b.tier));
  }
  return [...byId.values()];
}

export async function listEvents(pool: Pool): Promise<EventDto[]> {
  const { rows } = await pool.query<Row>(`${SELECT_EVENTS} ORDER BY e.starts_at, e.id`);
  return toEvents(rows);
}

export async function findEvent(pool: Pool, eventId: string): Promise<EventDto | undefined> {
  const { rows } = await pool.query<Row>(`${SELECT_EVENTS} WHERE e.id = $1`, [eventId]);
  return toEvents(rows)[0];
}
