import { buildApp } from './app.js';
import { loadEnv } from './shared/config/env.js';
import { verifyDatabaseConnection } from './shared/db/postgres.js';

const env = loadEnv();
const app = await buildApp(env);

if (env.STORAGE_MODE === 'postgres' && app.container.sql) {
  try {
    await verifyDatabaseConnection(app.container.sql, app.log);
  } catch {
    await app.close();
    process.exit(1);
  }
}

const shutdown = async () => {
  await app.close();
  if (process.env.CPU_PROFILE_SHUTDOWN === '1') process.exit(0);
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error, 'Failed to start server');
  process.exitCode = 1;
  await app.close();
}
