import { buildApp } from './app.js';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import inspector from 'node:inspector';
import { loadEnv } from './shared/config/env.js';
import { verifyDatabaseConnection } from './shared/db/postgres.js';

const env = loadEnv();
const app = await buildApp(env);
const profileSession =
  process.env.CPU_PROFILE_SHUTDOWN === '1'
    ? new inspector.Session()
    : undefined;
if (profileSession) {
  profileSession.connect();
  await new Promise<void>((resolve, reject) => {
    profileSession.post('Profiler.enable', (error) =>
      error ? reject(error) : resolve(),
    );
  });
  await new Promise<void>((resolve, reject) => {
    profileSession.post('Profiler.start', (error) =>
      error ? reject(error) : resolve(),
    );
  });
}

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
  if (profileSession) {
    const profile = await new Promise<inspector.Profiler.StopReturnType>(
      (resolve, reject) => {
        profileSession.post('Profiler.stop', (error, result) =>
          error ? reject(error) : resolve(result),
        );
      },
    );
    const filename = `eventflow-cpu-profile-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.cpuprofile`;
    await writeFile(
      path.resolve('perf-results', filename),
      JSON.stringify(profile.profile),
    );
    profileSession.disconnect();
    process.exit(0);
  }
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
process.on('message', (message: unknown) => {
  if (
    process.env.CPU_PROFILE_SHUTDOWN === '1' &&
    message &&
    typeof message === 'object' &&
    'type' in message &&
    message.type === 'profile-stop'
  ) {
    void shutdown();
  }
});

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error, 'Failed to start server');
  process.exitCode = 1;
  await app.close();
}
