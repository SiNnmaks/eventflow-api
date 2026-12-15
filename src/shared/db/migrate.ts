import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl)
  throw new Error('DATABASE_URL must be configured to run migrations');

const migrationsRoot = fileURLToPath(
  new URL('../../../migrations/', import.meta.url),
);
const sql = postgres(databaseUrl, { max: 1 });

async function migrationFiles(
  phase: 'structural' | 'indexes',
): Promise<string[]> {
  const directory = path.join(migrationsRoot, phase);
  return (await readdir(directory))
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

export async function migrateStructural(): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  for (const filename of await migrationFiles('structural')) {
    const id = `structural/${filename}`;
    const [applied] =
      await sql`SELECT id FROM schema_migrations WHERE id = ${id}`;
    if (applied) continue;
    const source = await readFile(
      path.join(migrationsRoot, 'structural', filename),
      'utf8',
    );
    await sql.begin(async (transaction) => {
      for (const statement of source
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)) {
        await transaction.unsafe(statement);
      }
      await transaction`INSERT INTO schema_migrations (id) VALUES (${id}) ON CONFLICT DO NOTHING`;
    });
    console.info(`Applied migration ${id}`);
  }
}

export async function migrateIndexes(): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  for (const filename of await migrationFiles('indexes')) {
    const id = `indexes/${filename}`;
    const [applied] =
      await sql`SELECT id FROM schema_migrations WHERE id = ${id}`;
    if (applied) continue;
    const source = await readFile(
      path.join(migrationsRoot, 'indexes', filename),
      'utf8',
    );
    for (const statement of source
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)) {
      await sql.unsafe(statement);
    }
    await sql`INSERT INTO schema_migrations (id) VALUES (${id}) ON CONFLICT DO NOTHING`;
    console.info(`Applied migration ${id}`);
  }
}

export async function runAllMigrations(): Promise<void> {
  await migrateStructural();
  await migrateIndexes();
}

try {
  const flag = process.argv[2];
  if (flag === '--structural') await migrateStructural();
  else if (flag === '--indexes') await migrateIndexes();
  else await runAllMigrations();
} finally {
  await sql.end();
}
