import { spawnSync } from 'node:child_process';
import path from 'node:path';
import postgres from 'postgres';

const root = process.cwd();
const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://eventflow:eventflow@localhost:5439/eventflow_test';

function run(command: string, args: string[], cwd = root): void {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function waitForPostgres(): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const sql = postgres(databaseUrl, { max: 1, connect_timeout: 1 });
    try {
      await sql`SELECT 1`;
      await sql.end();
      return;
    } catch {
      await sql.end({ timeout: 1 }).catch(() => undefined);
      if (attempt === 29) {
        throw new Error('PostgreSQL did not become ready after 30 attempts');
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

run('docker', ['compose', 'up', '-d', 'postgres']);
await waitForPostgres();

run(process.execPath, [
  'node_modules/tsx/dist/cli.mjs',
  'src/shared/db/migrate.ts',
]);
run(process.execPath, [
  'node_modules/vitest/vitest.mjs',
  'run',
  '--no-file-parallelism',
  'tests',
]);
run(
  process.execPath,
  [
    path.join(root, 'node_modules/vitest/vitest.mjs'),
    'run',
    '--config',
    'vitest.config.ts',
  ],
  path.join(root, 'packages/booking-engine'),
);
