-- Up Migration

CREATE TYPE ticket_tier AS ENUM ('VIP', 'FRONT_ROW', 'GA');
CREATE TYPE ticket_status AS ENUM ('AVAILABLE', 'HELD', 'SOLD');
CREATE TYPE booking_status AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED');

CREATE TABLE events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  venue      text NOT NULL,
  starts_at  timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Catalog: price and capacity per tier. Prices are integer cents (never floats for money).
CREATE TABLE ticket_tiers (
  event_id    uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  tier        ticket_tier NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  capacity    integer NOT NULL CHECK (capacity >= 0),
  PRIMARY KEY (event_id, tier)
);

CREATE TABLE bookings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text NOT NULL,
  event_id        uuid NOT NULL REFERENCES events (id),
  -- Client-generated key: a retried request (double click, network retry) maps to the
  -- same booking instead of creating a second one. Scoped per user.
  idempotency_key text NOT NULL,
  -- Hash of the request body, so reusing a key for a *different* request is rejected.
  request_hash    text NOT NULL,
  status          booking_status NOT NULL DEFAULT 'PENDING',
  -- Snapshot of what was ordered and at what price: [{ tier, quantity, unitPriceCents }].
  items           jsonb NOT NULL,
  total_cents     integer NOT NULL CHECK (total_cents >= 0),
  failure_reason  text,
  hold_expires_at timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_idempotency_uq UNIQUE (user_id, idempotency_key)
);

CREATE INDEX bookings_user_idx ON bookings (user_id, created_at DESC);
CREATE INDEX bookings_pending_expiry_idx ON bookings (hold_expires_at) WHERE status = 'PENDING';

-- One row per physical ticket. Modelling tickets individually (instead of a single
-- "remaining" counter per tier) means:
--   * a ticket can belong to at most one booking: `booking_id` is a single column, so
--     "the same ticket in two bookings" cannot even be represented;
--   * concurrent buyers lock *different* rows (FOR UPDATE SKIP LOCKED) instead of all
--     queueing on one hot counter row.
CREATE TABLE tickets (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL,
  tier       ticket_tier NOT NULL,
  seq        integer NOT NULL CHECK (seq > 0),
  status     ticket_status NOT NULL DEFAULT 'AVAILABLE',
  booking_id uuid REFERENCES bookings (id),
  held_until timestamptz,
  FOREIGN KEY (event_id, tier) REFERENCES ticket_tiers (event_id, tier) ON DELETE CASCADE,
  CONSTRAINT tickets_seq_uq UNIQUE (event_id, tier, seq),
  -- Invariants enforced by the database itself, as a last line of defence against bugs:
  -- an AVAILABLE ticket has no owner; HELD/SOLD tickets always have one.
  CONSTRAINT tickets_owner_ck CHECK ((status = 'AVAILABLE') = (booking_id IS NULL)),
  -- Only HELD tickets carry a hold expiry.
  CONSTRAINT tickets_hold_ck CHECK ((status = 'HELD') = (held_until IS NOT NULL))
);

-- Partial index: the "find free tickets" query and availability counts only ever look
-- at AVAILABLE rows, so the index stays small as tickets sell.
CREATE INDEX tickets_available_idx ON tickets (event_id, tier, seq) WHERE status = 'AVAILABLE';
CREATE INDEX tickets_booking_idx ON tickets (booking_id) WHERE booking_id IS NOT NULL;

-- Down Migration

DROP TABLE tickets;
DROP TABLE bookings;
DROP TABLE ticket_tiers;
DROP TABLE events;
DROP TYPE booking_status;
DROP TYPE ticket_status;
DROP TYPE ticket_tier;
