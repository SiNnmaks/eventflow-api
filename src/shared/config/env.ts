export interface AppConfig {
  NODE_ENV: string;
  HOST: string;
  PORT: number;
  LOG_LEVEL: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(source.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return {
    NODE_ENV: source.NODE_ENV ?? 'development',
    HOST: source.HOST ?? '0.0.0.0',
    PORT: port,
    LOG_LEVEL: source.LOG_LEVEL ?? 'info',
  };
}
