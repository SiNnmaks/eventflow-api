CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_venue_summary
  ON bookings (venue_id) INCLUDE (id, status, total_cents);
