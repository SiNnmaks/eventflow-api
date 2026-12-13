import { buildApp } from './app.js';
import { loadEnv } from './shared/config/env.js';

const env = loadEnv();
const app = buildApp();

try {
  await app.listen({ host: env.host, port: env.port });
} catch (error) {
  app.log.error(error, 'Failed to start server');
  process.exitCode = 1;
  await app.close();
}
