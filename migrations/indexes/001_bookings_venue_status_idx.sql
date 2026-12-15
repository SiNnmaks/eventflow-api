CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_venue_status ON bookings (venue_id, status);
