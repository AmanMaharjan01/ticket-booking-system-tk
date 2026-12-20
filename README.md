# Concert Ticket Booking System

An end-to-end concert ticket booking app: a **React + TypeScript** frontend and a **Node.js + TypeScript** API on **PostgreSQL**. Users browse concerts, see live availability per tier (VIP $100, Front Row $50, General Admission $10), and book one or more tickets per tier with a simulated payment.

The core requirement — **two users must never book the same ticket** — is enforced in the database with row-level locks and constraints, proven by concurrency tests, and explained in [How double-booking is prevented](#how-double-booking-is-prevented).

![Booking 1 VIP + 2 General Admission tickets: pick tiers, pay with the simulated card, get assigned seats, see it in My bookings](docs/demo.gif)

<sub>Browse events → pick 1 VIP + 2 GA → pay with the simulated test card → booking confirmed with specific tickets → My bookings. Higher-quality version: [docs/demo.mp4](docs/demo.mp4).</sub>

- [Quick start](#quick-start)
- [Architecture](#architecture)
- [How double-booking is prevented](#how-double-booking-is-prevented)
- [API](#api)
- [Testing](#testing)
- [Decisions and trade-offs](#decisions-and-trade-offs)
- [Scaling to 1M DAU / 50k concurrent](#scaling-to-1m-dau--50k-concurrent-users)
- [Availability: 99.99%](#availability-9999)
- [Performance: booking p95 < 500 ms](#performance-booking-p95--500-ms)
- [What I would do next](#what-i-would-do-next)

---

## Quick start

### Option A — everything in Docker (one command)

Requires Docker.

```bash
docker compose up --build
```

| Service  | URL                                               |
| -------- | ------------------------------------------------- |
| App      | http://localhost:8080                             |
| API      | http://localhost:4000/api                         |
| API docs | http://localhost:4000/docs (OpenAPI / Swagger UI) |
| Postgres | `localhost:5433` (user/password/db: `booking`)    |

Compose starts Postgres, runs a one-shot `migrate` job (schema + two demo concerts), then the API and the frontend (static build served by nginx).

### Option B — local development (hot reload)

Requires Node.js 24+ and Docker (for Postgres only).

```bash
npm run install:all                       # root tooling + frontend + backend
cp backend/.env.example backend/.env      # local settings (Windows: copy)
npm run db:up                             # Postgres in Docker on port 5433
npm run db:migrate && npm run db:seed     # schema + demo concerts

npm run dev:backend                       # API on http://localhost:4000 (terminal 1)
npm run dev                               # app on http://localhost:5173  (terminal 2)
```

Frontend only, without a backend (API mocked in the browser with MSW):

```bash
npm run dev:mock
```

### Trying it out

- Pick a concert, choose quantities per tier, and book.
- Payment is simulated with test cards: **•••• 4242 succeeds**, **•••• 0002 is declined** (tickets are released).
- Users are mocked: each browser gets a random guest id (stored in `localStorage`, sent as `X-User-Id`). Open a private window to be a second user and race yourself for the last tickets.

### Useful scripts (from the repo root)

| Command                              | What it does                                                   |
| ------------------------------------ | -------------------------------------------------------------- |
| `npm test`                           | Unit tests, frontend + backend (no database needed)            |
| `npm run test:integration`           | Backend tests against real Postgres, incl. concurrency races   |
| `npm run test:stories`               | Every Storybook story as a test in Chromium, incl. a11y checks |
| `npm run lint` / `npm run typecheck` | Both apps                                                      |
| `npm run storybook`                  | Component explorer on http://localhost:6006                    |
| `npm --prefix backend run load-test` | Fire concurrent bookings at the running API, print p50/p95/p99 |

---

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React SPA] -->|static files| W[nginx / CDN]
  B -->|JSON over HTTPS<br/>Idempotency-Key, X-User-Id| A[Booking API<br/>Fastify, stateless]
  A -->|transactions,<br/>row locks| P[(PostgreSQL)]
  A -->|charge, idempotent| G[Payment gateway<br/>simulated]
  S[Hold sweeper<br/>in every API instance] -->|release expired holds| P
```

```
booking-system/
├── frontend/          React 19, TypeScript, Vite, TanStack Query, Tailwind, Storybook
├── backend/           Node 24, Fastify, Zod, pg (plain SQL), node-pg-migrate
│   ├── migrations/    Schema, constraints and indexes (plain SQL)
│   ├── src/modules/   events, bookings, health (routes → service → repository)
│   └── test/          Integration tests against real Postgres
├── docker-compose.yml Postgres + migrate job + API + frontend
└── .husky/            Git hooks: lint-staged, commitlint, typecheck + tests on push
```

**Frontend.** Each page is lazy-loaded (its own JS chunk); React lives in a separate long-cached chunk. Server state is handled by TanStack Query, and every API response is validated with Zod so a contract change fails loudly. Event times are shown in the viewer's own time zone; all prices in USD.

**Backend.** A stateless Fastify API. Zod schemas validate every request and generate the OpenAPI docs. All inventory logic is plain SQL in [`bookings.repository.ts`](backend/src/modules/bookings/bookings.repository.ts) so the locking is visible and commented.

### Data model

| Table          | Purpose                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `events`       | Concerts                                                                                       |
| `ticket_tiers` | Price (integer cents) and capacity per tier per event                                          |
| `tickets`      | **One row per physical ticket**: `status` AVAILABLE → HELD → SOLD, and the owning `booking_id` |
| `bookings`     | An order: status, items with prices at time of purchase, total, idempotency key, hold expiry   |

See [`migrations/1797300000000_init.sql`](backend/migrations/1797300000000_init.sql).

---

## How double-booking is prevented

### The booking flow

A booking happens in three short steps, so **no database lock is ever held while waiting on the payment provider**:

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant DB as Postgres
  participant PSP as Payment (simulated)
  C->>A: POST /bookings (Idempotency-Key)
  A->>DB: TX1: insert booking PENDING (unique key)<br/>lock + HOLD tickets (FOR UPDATE SKIP LOCKED)
  DB-->>A: commit
  A->>PSP: charge(idempotencyKey = bookingId)
  PSP-->>A: ok / declined
  A->>DB: TX2: lock booking row<br/>HELD→SOLD + CONFIRMED, or release + FAILED
  A-->>C: 201 booking / 402 declined / 409 sold out
```

### 1. One row per ticket, taken with a single locking statement

The heart of it ([`holdTickets`](backend/src/modules/bookings/bookings.repository.ts)):

```sql
WITH picked AS (
  SELECT id FROM tickets
  WHERE event_id = $1 AND tier = $2 AND status = 'AVAILABLE'
  ORDER BY seq
  LIMIT $3
  FOR UPDATE SKIP LOCKED          -- lock the rows we pick; skip rows others are locking
)
UPDATE tickets t
SET status = 'HELD', booking_id = $4, held_until = $5
FROM picked WHERE t.id = picked.id
```

- **`FOR UPDATE`** — a ticket row can be locked by only one transaction at a time. After acquiring the lock, Postgres re-checks `status = 'AVAILABLE'` against the latest committed version, so a ticket sold a moment ago is never picked again.
- **Check and write are one statement** — there is no gap between "is it free?" and "take it".
- **`SKIP LOCKED`** — concurrent buyers don't queue behind each other; each takes _different_ free tickets in parallel. This avoids the classic hot-row bottleneck of a single `remaining` counter per tier.
- If fewer tickets were held than requested, the transaction **rolls back**: the booking row and any tickets already held for other tiers vanish (orders are all-or-nothing). The client gets `409 INSUFFICIENT_INVENTORY` with how many are left.

Example — two buyers race for the last VIP ticket:

```
Buyer A                                     Buyer B
BEGIN                                       BEGIN
SELECT … FOR UPDATE SKIP LOCKED → VIP-050
                                            SELECT … FOR UPDATE SKIP LOCKED
                                              → VIP-050 is locked: skipped → 0 rows
UPDATE VIP-050 → HELD (booking A)           ROLLBACK → 409 "sold out"
COMMIT
```

### 2. The database enforces the invariants, not just the code

- A ticket has a single `booking_id` column, so "one ticket in two bookings" **cannot be represented**.
- Check constraints: an `AVAILABLE` ticket has no owner; `HELD`/`SOLD` tickets always have one; only `HELD` tickets have a hold expiry.
- Prices come from `ticket_tiers` at booking time and are snapshotted on the booking; the client never sends prices.

### 3. No deadlocks

- Multi-tier orders always lock tiers in the same order (VIP → Front Row → GA).
- Every state change of a booking (confirm, fail, expire) locks the **booking row first, then its tickets**.
- Transient conflicts Postgres still reports (`40001`, `40P01`) are retried with jittered backoff ([`withTransaction`](backend/src/db/transaction.ts)).

### 4. Holds and crash safety

Tickets are `HELD` with an expiry (`HOLD_TTL_SECONDS`, default 5 min) while payment runs. If the API dies mid-payment, a **sweeper** (in every API instance, safe to run concurrently thanks to `SKIP LOCKED`) expires the booking and releases its tickets. If a payment finishes _after_ its hold expired, the settle step sees the booking is no longer `PENDING` and refuses to confirm (a real system would refund). Hold expiry uses the database clock, so app servers with skewed clocks agree.

### 5. Idempotency: retries and double-clicks never book twice

- `POST /bookings` requires an `Idempotency-Key` header. The booking row is inserted with a unique `(user_id, idempotency_key)` constraint as the very first step of TX1.
- Two identical requests at once: the second `INSERT … ON CONFLICT DO NOTHING` waits on the first one's uncommitted row, then returns the **same booking** (`200`, `Idempotent-Replayed: true`), or `202` if it's still paying.
- Same key, different body → `422 IDEMPOTENCY_KEY_REUSED` (detected via a hash of the request).
- The frontend keeps one key per purchase attempt: a **network error keeps the key** (the outcome is unknown, so "Retry" must be the same request), while editing the order or a definite answer (sold out, declined) starts a new one. The Book button is disabled while a request is in flight.
- The booking id is passed to the payment provider as _its_ idempotency key, so a retried charge can't charge twice.

### Proof

[`backend/test/concurrency.test.ts`](backend/test/concurrency.test.ts) and [`bookings.test.ts`](backend/test/bookings.test.ts) run against real Postgres with a 20-connection pool, so requests genuinely race:

| Scenario                                       | Result                                                    |
| ---------------------------------------------- | --------------------------------------------------------- |
| 50 users race for 5 VIP tickets                | exactly 5 × `201`, 45 × `409`, 5 distinct tickets         |
| 40 users, random quantities, 25 tickets        | never oversold; everyone gets exactly what they asked for |
| Multi-tier order where one tier runs out       | nothing held, nothing sold (all-or-nothing)               |
| 20 orders locking tiers in opposite orders     | all succeed, no deadlock                                  |
| 10 concurrent retries with one idempotency key | exactly one booking                                       |
| Declined payment                               | booking `FAILED`, tickets back on sale                    |
| Hold expires mid-payment                       | not confirmed, tickets released                           |

Plus a manual rush against the running API: **200 buyers for the last 17 VIP tickets → 17 × `201`, 183 × `409`, 20/20 sold, no oversell.**

---

## API

Interactive docs: **http://localhost:4000/docs**. All errors share one shape: `{ code, message, details? }`.

| Method | Path                        | Notes                                                                                                 |
| ------ | --------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET    | `/api/events`               | Events with live availability per tier                                                                |
| GET    | `/api/events/:eventId`      | One event                                                                                             |
| POST   | `/api/bookings`             | Headers `X-User-Id`, `Idempotency-Key`. Body `{ eventId, items: [{ tier, quantity }], paymentToken }` |
| GET    | `/api/bookings`             | Current user's bookings                                                                               |
| GET    | `/api/bookings/:id`         | One of the current user's bookings                                                                    |
| GET    | `/api/health`, `/api/ready` | Liveness (process up) / readiness (database reachable)                                                |

`POST /api/bookings` responses: `201` confirmed · `200` idempotent replay · `202` identical request still processing · `400` validation · `402 PAYMENT_FAILED` · `409 INSUFFICIENT_INVENTORY` / `BOOKING_EXPIRED` · `422 IDEMPOTENCY_KEY_REUSED` · `429` rate limited.

Limits: 1–10 tickets per tier per booking; booking attempts are rate-limited per user (20/min by default).

---

## Testing

| Layer               | Tool                                       | What it covers                                                                                                          |
| ------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Backend integration | Vitest + real Postgres                     | Concurrency races, idempotency, payment failure, hold expiry, API contract                                              |
| Backend unit        | Vitest                                     | Request hashing, payment simulator                                                                                      |
| Frontend pages      | Vitest + Testing Library + MSW             | Full routes incl. lazy loading: browse, book, declined card, sold out, network-failure retry reuses the idempotency key |
| Components          | Storybook + Vitest browser mode (Chromium) | Every story rendered, interactions asserted, **axe accessibility checks fail the build**                                |

The integration suite wipes its database before running and refuses any database whose name doesn't end in `_test`. Git hooks run lint-staged on commit, commitlint on the message, and typecheck + unit tests on push.

---

## Decisions and trade-offs

| Decision                                                            | Why                                                                                                                                                                          | Trade-off                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Postgres row locks** (not Redis locks, not a queue) for inventory | Correctness lives in one ACID store; constraints back it up; no distributed-lock edge cases (expiry, fencing)                                                                | All writes for one event go to one primary — fine to a high ceiling, see scaling                                                                                                                                                                                |
| **One row per ticket** (not a counter per tier)                     | "Same ticket twice" is unrepresentable; `SKIP LOCKED` lets buyers proceed in parallel; real ticket numbers (VIP-007)                                                         | More rows (one per seat) and a `count(*)` for availability — cheap with the partial index, cached at scale                                                                                                                                                      |
| **`SKIP LOCKED`**                                                   | No queueing on hot rows during a rush → stable latency                                                                                                                       | Near sell-out, a buyer can get "sold out" for tickets another in-flight transaction then rolls back; they can retry. Never oversells                                                                                                                            |
| **Hold → pay → settle** (two transactions)                          | No locks held during the (slow, external) payment call                                                                                                                       | Needs a hold TTL + sweeper for crash recovery                                                                                                                                                                                                                   |
| **READ COMMITTED + explicit locks** (not SERIALIZABLE)              | Locks say exactly what's protected; no surprise serialization failures under load                                                                                            | Correctness depends on every write path locking — centralised in one repository file, covered by tests                                                                                                                                                          |
| **Idempotency in the bookings table**                               | Same transaction as the booking, so key and booking can't diverge                                                                                                            | Keys live as long as bookings (fine here; a TTL'd store at larger scale)                                                                                                                                                                                        |
| **Plain SQL** (no ORM)                                              | The locking _is_ the assignment; it should be readable and reviewable                                                                                                        | Hand-written row mapping                                                                                                                                                                                                                                        |
| **Fastify + Zod**                                                   | Schema-first; one Zod schema gives request validation, handler types, response filtering and OpenAPI; radix-tree routing, pino logging, `inject()` for in-process race tests | Smaller ecosystem than Express. Zod replaces Fastify's default compiled validators/serialisers (Ajv, fast-json-stringify), so per-request validation is slower — well under 1 ms, negligible next to the DB; a hot route could switch back to plain JSON Schema |
| **Mocked users via `X-User-Id`**                                    | Auth is out of scope per the brief                                                                                                                                           | Anyone can claim any id; with auth this comes from a verified token                                                                                                                                                                                             |
| **Synchronous booking response**                                    | Simple UX: one request, final answer, p95 well under 500 ms                                                                                                                  | At extreme peaks, a queue-based flow (see below) gives more headroom                                                                                                                                                                                            |
| **Frontend validates responses with Zod; schemas duplicated**       | Contract drift fails loudly                                                                                                                                                  | Two copies of the schemas; a shared package (npm workspaces) would remove that                                                                                                                                                                                  |
| **Monorepo**                                                        | One clone, one `docker compose up`, atomic cross-stack commits                                                                                                               | Frontend and backend still deploy independently via separate images                                                                                                                                                                                             |
| **Money as integer cents, USD everywhere**                          | No floating-point errors; brief asks for single-currency display                                                                                                             | Multi-currency would need FX rates and price snapshots per currency                                                                                                                                                                                             |

---

## Scaling to 1M DAU / 50k concurrent users

### High-level architecture

```mermaid
%%{init: {'themeVariables': {'fontSize': '14px'}, 'flowchart': {'padding': 18, 'nodeSpacing': 90, 'rankSpacing': 90}}}%%
flowchart TB
  U([Users worldwide])

  subgraph Edge["Edge: global"]
    CDN[/"CDN<br/>app + cached availability"/]
    WR{{"Waiting room<br/>lets buyers in gradually<br/><i>IP rate limit + bot check</i>"}}
  end

  subgraph Region["Home region: several data centres"]
    LB(("Load<br/>balancer"))
    subgraph Svc["Services: stateless, many copies"]
      WRS["Waiting-room<br/>service"]
      API[["Booking API"]]
    end
    R[("Redis<br/>rate limits +<br/>waiting line")]
    RS[("Redis<br/>replica")]
    PG[("Postgres<br/>primary")]
    SB[("Standby")]
    RR[("Read<br/>replicas")]
  end

  PAY>"Payment provider"]

  U -->|"First: browse"| CDN
  CDN -->|"Then: book"| WR
  CDN -.->|cache miss| LB
  WR -->|"join line,<br/>then admitted"| LB
  LB --> WRS
  LB -->|with signed pass| API
  WRS -.->|keeps the line in| R
  API -->|"Step 1: rate limit"| R
  API -->|"Step 2: hold<br/>Step 4: confirm"| PG
  API -->|"Step 3: charge"| PAY
  API -->|reads| RR
  PG -.->|failover copy| SB
  R -.->|failover copy| RS
  PG -.->|copy| RR
```

<sub>Steps 1–4 are the order of one booking.</sub>

| Piece | What it does | Why it scales |
|---|---|---|
| CDN | Serves the app and `GET /events` (max-age=2s) | 50k users refreshing become a few requests/s to our servers |
| Waiting room | Gate at the edge: rate limit per IP, bot check, and checks the signed pass without a network call | Turns an on-sale spike into a steady stream the backend is sized for |
| Waiting-room service | Joins buyers to the line (one place per user, `ZADD NX`), reports their place, issues signed passes | Keeps Redis private; tiny, stateless, scales on its own |
| Load balancer + services | Routes `/queue` to the waiting-room service and `/api` to the Booking API. Origin only accepts CDN traffic, and the Booking API re-checks the pass, so nobody skips the line | Stateless servers: add more horizontally; unhealthy ones are skipped |
| Redis + replica | Rate limits shared by all servers, waiting-room line (private, never reached from the edge). Replica takes over automatically (Sentinel or managed Redis) | In memory; spam clicks are stopped before the database |
| Postgres primary (via PgBouncer) | The only place tickets are held and sold | `SKIP LOCKED` keeps buyers parallel; transactions are short |
| Standby | Copy of the primary in another data centre | Automatic failover keeps bookings available |
| Read replicas | Event pages and booking history | Keep browsing load off the primary |
| Shards by `event_id` (later) | More than one primary can take | Each booking touches one event, so no cross-shard transactions |

**Back-of-envelope.** 1M daily users, mostly browsing. Even if 10% book, that's ~100k bookings/day ≈ 1–2/s on average. The design target is the **spike**: an on-sale where 50k people are on the page and, say, 5k try to book in the same minute (~100 bookings/s, bursts higher), while 50k clients refresh availability.

**Reads (the bulk of the traffic) — kept off the primary database**

- Frontend is static: served from a **CDN** worldwide.
- `GET /events` already sends `Cache-Control: public, max-age=2, stale-while-revalidate=10`, so a CDN absorbs availability polling: 50k clients become a handful of origin requests per second per event. Slightly stale counts are harmless — the booking path re-checks under lock.
- Beyond that: **read replicas** for availability/booking history, or a Redis counter per tier updated from the primary.

**Writes — the booking path**

- The API is **stateless** → scale horizontally behind a load balancer (autoscale on CPU/latency). Rate limits move to Redis or the API gateway so they're global, not per-instance.
- **Connection pooling** (PgBouncer, transaction mode) so hundreds of API instances share a bounded number of Postgres connections.
- Each booking is two short transactions touching a few rows. `SKIP LOCKED` means concurrent buyers of the same tier don't serialise on one row, so one well-sized Postgres primary handles **thousands of bookings/s** — far above the estimate.
- **Hot events / extreme on-sales**: put a **virtual waiting room** (queue + admission tokens) in front of the booking page to admit buyers at the rate the system is sized for. That turns a thundering herd into a steady stream and is fairer to users.
- **Beyond one primary**: shard by `event_id` (every booking touches exactly one event, so there are no cross-shard transactions), e.g. Citus or separate clusters per region/event group.

**Global users**

- CDN edges serve the app and cached reads close to users everywhere.
- Inventory must have **one source of truth per event** to stay strongly consistent. Writes go to the event's home region; the extra cross-region round trip (~100–250 ms) still fits in the p95 budget. Read replicas in other regions serve browsing.
- Event times are rendered in each viewer's local time zone; prices are always USD.

---

## Availability: 99.99%

99.99% allows ~52 minutes of downtime a year, so every component needs redundancy and failures must be survivable without humans.

| Layer            | How                                                                                                                                                                                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend         | Static files on a multi-region CDN — no servers to fail                                                                                                                                                                                                                                      |
| API              | ≥3 stateless instances across availability zones; load balancer health checks (`/api/ready` takes an instance out if it can't reach the DB; `/api/health` is liveness only, so a DB blip doesn't restart healthy pods)                                                                       |
| Deploys          | Rolling/blue-green; graceful shutdown on `SIGTERM` (stop accepting, finish in-flight bookings, close the pool); migrations run as a separate one-shot job, backward-compatible (expand → migrate → contract)                                                                                 |
| Database         | Managed Postgres with a **synchronous standby in another AZ** and automatic failover (e.g. RDS Multi-AZ / Aurora / Cloud SQL HA), point-in-time recovery, cross-region replica for disaster recovery                                                                                         |
| Failure handling | Committed bookings are durable; a request in flight during a DB failover fails cleanly and the client retries **with the same idempotency key**, so retries are safe. Abandoned holds expire by themselves. Statement and idle-in-transaction timeouts stop one bad query from holding locks |
| Payments         | Provider-side idempotency key = booking id; unknown outcomes (timeouts) are reconciled from provider webhooks rather than guessed                                                                                                                                                            |
| Overload         | Rate limits, a waiting room for on-sales, and autoscaling keep the system inside its tested envelope instead of falling over                                                                                                                                                                 |
| Observability    | Structured JSON logs with a request id on every response (`X-Request-Id`); in production add metrics (p95/p99 per route, pool saturation, lock waits, sweeper activity) and alerts on SLOs                                                                                                   |

---

## Performance: booking p95 < 500 ms

Measured locally (one API process in dev mode, Postgres in Docker, simulated payment adding **30–120 ms** per booking) with `npm --prefix backend run load-test`:

| Scenario                                | Requests | Concurrency | p50    | p95        | p99    |
| --------------------------------------- | -------- | ----------- | ------ | ---------- | ------ |
| Normal booking (GA, plenty of stock)    | 300      | 25          | 149 ms | **310 ms** | 355 ms |
| Sell-out rush (200 buyers, 17 VIP left) | 200      | 50          | 126 ms | **332 ms** | 379 ms |

Why it stays fast:

- Each transaction is a handful of indexed statements; the partial index `tickets_available_idx` only contains unsold tickets, so "find free tickets" stays small as an event sells out.
- No lock is held during payment, and `SKIP LOCKED` means no waiting behind other buyers.
- Low framework overhead (Fastify's radix-tree routing, pino logging); a bounded connection pool; `statement_timeout` and `idle_in_transaction_session_timeout` cap worst cases. Request/response validation uses Zod rather than Fastify's faster compiled defaults — a deliberate trade for end-to-end types, costing well under 1 ms against a ~150 ms booking dominated by the database and payment call.
- In production: the API runs compiled JS with JSON logs (faster than this dev setup), and the database is in the same region as the API instances writing to it. The biggest variable is the real payment provider — if it's slow, the response can return once tickets are held and confirm asynchronously.

---

## What I would do next

- **Auth** (OIDC/JWT) replacing `X-User-Id`; per-user purchase limits per event.
- **Waiting room** for high-demand on-sales.
- **Redis** for global rate limits and an availability cache; metrics + tracing (OpenTelemetry).
- **Shared API schema package** between frontend and backend (npm workspaces), or generate the client from the OpenAPI spec.
- **Load test in CI** against a production-like environment (k6), with p95 budgets as gates.
- Seat maps (choose a specific seat) — the one-row-per-ticket model already supports it.
