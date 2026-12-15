import { spawnSync } from 'node:child_process';
import postgres from 'postgres';

const root = process.cwd();
function run(command: string, args: string[], env = process.env): void {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function databaseUrl(database: string): string {
  const url = new URL(
    'postgres://eventflow:eventflow@localhost:5439/eventflow',
  );
  url.pathname = `/${database}`;
  return url.toString();
}

async function waitForPostgres(): Promise<void> {
  const url = databaseUrl('eventflow');
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const sql = postgres(url, { max: 1, connect_timeout: 1 });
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

run('docker', ['compose', 'up', '-d']);
await waitForPostgres();

for (const database of ['eventflow', 'eventflow_test']) {
  run(
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'src/shared/db/migrate.ts'],
    { ...process.env, DATABASE_URL: databaseUrl(database) },
  );
}

for (const directory of ['unit', 'integration', 'e2e']) {
  const targets =
    directory === 'integration'
      ? [
          'tests/integration/postgres-repositories.test.ts',
          'tests/integration/postgres-flows.test.ts',
        ]
      : [`tests/${directory}`];
  for (const target of targets) {
    run(
      process.execPath,
      ['node_modules/vitest/vitest.mjs', 'run', target],
      directory === 'unit'
        ? process.env
        : {
            ...process.env,
            DATABASE_URL: databaseUrl('eventflow_test'),
          },
    );
  }
}
run(process.execPath, [
  'node_modules/vitest/vitest.mjs',
  'run',
  '--config',
  'packages/booking-engine/vitest.config.ts',
]);
