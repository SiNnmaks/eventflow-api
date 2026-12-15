CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_venue_status_event
  ON bookings (venue_id, status, event_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_status_created_id
  ON bookings (status, created_at, id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_bookings_venue_status_total
  ON bookings (venue_id, status) INCLUDE (total_cents);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_events_time_range
  ON events (start_time, end_time);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_booking_services_service
  ON booking_services (service_id, booking_id);
