/**
 * Tiny load test for POST /api/bookings against a running API.
 *
 *   npm run load-test                     # 300 bookings, 25 in flight
 *   REQUESTS=1000 CONCURRENCY=50 npm run load-test
 *
 * Each request books 1 ticket as a different user (so per-user rate limits don't
 * apply) and reports latency percentiles plus how many succeeded / sold out.
 * Note: it really books tickets in whatever database the API uses.
 */
const API = process.env.API_URL ?? 'http://localhost:4000/api';
const REQUESTS = Number(process.env.REQUESTS ?? 300);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 25);
const TIER = process.env.TIER ?? 'GA';

interface EventSummary {
  id: string;
  name: string;
  tiers: { tier: string; available: number }[];
}

const events = (await (await fetch(`${API}/events`)).json()) as EventSummary[];
const event = process.env.EVENT_ID
  ? events.find((e) => e.id === process.env.EVENT_ID)
  : events.find((e) => e.tiers.some((t) => t.tier === TIER && t.available > 0));
if (!event) throw new Error(`No event with ${TIER} tickets available`);

const runId = Date.now().toString(36);
const latencies: number[] = [];
const statuses = new Map<number, number>();
let next = 0;

async function worker() {
  while (next < REQUESTS) {
    const i = next++;
    const started = performance.now();
    const res = await fetch(`${API}/bookings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-user-id': `load-${runId}-${i}`,
        'idempotency-key': `load-${runId}-${i}`,
      },
      body: JSON.stringify({ eventId: event?.id, items: [{ tier: TIER, quantity: 1 }] }),
    });
    await res.arrayBuffer();
    latencies.push(performance.now() - started);
    statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
  }
}

const started = performance.now();
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
const elapsed = (performance.now() - started) / 1000;

latencies.sort((a, b) => a - b);
const pct = (p: number) =>
  latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] ?? 0;

console.log(`Event: ${event.name} (${TIER})`);
console.log(
  `${REQUESTS} requests, ${CONCURRENCY} concurrent, ${elapsed.toFixed(1)}s, ${(REQUESTS / elapsed).toFixed(0)} req/s`,
);
console.log(`Status codes: ${[...statuses].map(([s, n]) => `${s}×${n}`).join(', ')}`);
console.log(
  `Latency ms: p50 ${pct(50).toFixed(0)}, p95 ${pct(95).toFixed(0)}, p99 ${pct(99).toFixed(0)}, max ${(latencies.at(-1) ?? 0).toFixed(0)}`,
);
