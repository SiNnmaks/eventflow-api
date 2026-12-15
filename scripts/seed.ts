import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl)
  throw new Error('DATABASE_URL must be configured to seed data');
const sql = postgres(databaseUrl, { max: 1 });
try {
  await sql`INSERT INTO venues (id, name, capacity, hourly_rate_cents) VALUES
    ('10000000-0000-4000-8000-000000000001', 'Riverside Hall', 150, 12000),
    ('10000000-0000-4000-8000-000000000002', 'Garden Pavilion', 80, 8000)
    ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO services (id, name, category, price_type, price_cents) VALUES
    ('20000000-0000-4000-8000-000000000001', 'Catering', 'food', 'fixed', 50000),
    ('20000000-0000-4000-8000-000000000002', 'Photography', 'media', 'hourly', 15000),
    ('20000000-0000-4000-8000-000000000003', 'Sound system', 'equipment', 'fixed', 10000)
    ON CONFLICT DO NOTHING`;
} finally {
  await sql.end();
}
