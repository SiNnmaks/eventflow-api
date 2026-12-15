import postgres from 'postgres';

const url =
  process.env.DATABASE_URL ??
  'postgres://eventflow:eventflow@localhost:5439/eventflow';
const sql = postgres(url, { max: 4 });
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const batch = async <T>(rows: T[], insert: (part: T[]) => Promise<unknown>) => {
  for (let i = 0; i < rows.length; i += 1000)
    await insert(rows.slice(i, i + 1000));
};

try {
  await batch(
    Array.from({ length: 20 }, (_, i) => ({
      id: uuid(i + 1),
      name: `Perf venue ${i + 1}`,
      capacity: 100 + i * 10,
      hourly_rate_cents: 10000 + i * 500,
      is_active: true,
    })),
    async (rows) =>
      sql`INSERT INTO venues ${sql(rows)} ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
  );
  await batch(
    Array.from({ length: 30 }, (_, i) => ({
      id: uuid(100 + i),
      name: `Perf service ${i + 1}`,
      category: `category-${i % 5}`,
      price_type: i % 2 ? 'fixed' : 'hourly',
      price_cents: 5000 + i * 100,
    })),
    async (rows) =>
      sql`INSERT INTO services ${sql(rows)} ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
  );
  const events = Array.from({ length: 10000 }, (_, i) => {
    const start = new Date(Date.UTC(2025, 0, 1 + (i % 700), 9 + (i % 8)));
    return {
      id: uuid(1000 + i),
      organizer_id: uuid(50000 + (i % 200)),
      title: `Perf event ${i + 1}`,
      start_time: start,
      end_time: new Date(start.getTime() + 3_600_000),
      expected_guests: 30 + (i % 200),
      budget_cents: 100000 + (i % 50000),
      status: ['draft', 'planned', 'active', 'completed', 'cancelled'][i % 5]!,
    };
  });
  await batch(
    events,
    async (rows) =>
      sql`INSERT INTO events ${sql(rows)} ON CONFLICT (id) DO NOTHING`,
  );
  const bookings = Array.from({ length: 100000 }, (_, i) => ({
    id: uuid(20000 + i),
    event_id: uuid(1000 + (i % 10000)),
    venue_id: uuid(1 + (i % 20)),
    status: ['confirmed', 'cancelled', 'pending'][i % 3]!,
    venue_rate_snapshot_cents: 10000 + (i % 20) * 500,
    discount_percent: i % 4 === 0 ? 10 : 0,
    total_cents: 50000 + (i % 150000),
    created_at: new Date(Date.UTC(2025, 0, 1) + i * 60_000),
  }));
  await batch(
    bookings,
    async (rows) =>
      sql`INSERT INTO bookings ${sql(rows)} ON CONFLICT (id) DO NOTHING`,
  );
  await batch(
    bookings.flatMap((booking, i) => [
      {
        booking_id: booking.id,
        service_id: uuid(100 + (i % 30)),
        unit_price_snapshot_cents: 5000 + (i % 30) * 100,
        pricing_type_snapshot: i % 2 ? 'fixed' : 'hourly',
      },
    ]),
    async (rows) =>
      sql`INSERT INTO booking_services ${sql(rows)} ON CONFLICT DO NOTHING`,
  );
  for (const table of [
    'venues',
    'services',
    'events',
    'bookings',
    'booking_services',
  ])
    await sql.unsafe(`ANALYZE ${table}`);
  console.log(
    'Seeded deterministic perf dataset (20 venues, 30 services, 10,000 events, 100,000 bookings).',
  );
} finally {
  await sql.end();
}
