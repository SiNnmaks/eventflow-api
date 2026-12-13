CREATE TABLE IF NOT EXISTS venues (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) > 0),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  hourly_rate_cents INTEGER NOT NULL CHECK (hourly_rate_cents >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) > 0),
  category TEXT NOT NULL,
  price_type TEXT NOT NULL CHECK (price_type IN ('fixed', 'hourly')),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY,
  organizer_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (length(title) > 0),
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  expected_guests INTEGER NOT NULL CHECK (expected_guests > 0),
  budget_cents INTEGER NOT NULL CHECK (budget_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('draft', 'planned', 'active', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT events_time_range CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id),
  venue_id UUID NOT NULL REFERENCES venues(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  venue_rate_snapshot_cents INTEGER NOT NULL CHECK (venue_rate_snapshot_cents >= 0),
  discount_percent INTEGER NOT NULL CHECK (discount_percent IN (0, 10)),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_venue_status
  ON bookings (venue_id, status);

CREATE TABLE IF NOT EXISTS booking_services (
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES services(id),
  unit_price_snapshot_cents INTEGER NOT NULL CHECK (unit_price_snapshot_cents >= 0),
  pricing_type_snapshot TEXT NOT NULL CHECK (pricing_type_snapshot IN ('fixed', 'hourly')),
  PRIMARY KEY (booking_id, service_id)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  idempotency_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (idempotency_key, endpoint)
);
