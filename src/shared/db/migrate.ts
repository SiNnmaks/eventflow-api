import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl)
  throw new Error('DATABASE_URL must be configured to run migrations');

const migrationsDirectory = fileURLToPath(
  new URL('../../../migrations/', import.meta.url),
);
const migrationFiles = (await readdir(migrationsDirectory))
  .filter((filename) => filename.endsWith('.sql'))
  .sort((left, right) => left.localeCompare(right));
const sql = postgres(databaseUrl, { max: 1 });

try {
  for (const filename of migrationFiles) {
    const source = await readFile(
      path.join(migrationsDirectory, filename),
      'utf8',
    );
    const statements = source
      .split(';')
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) await sql.unsafe(statement);
    console.info(`Applied migration ${filename}`);
  }
} finally {
  await sql.end();
}
