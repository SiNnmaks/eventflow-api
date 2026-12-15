export interface AppConfig {
  NODE_ENV: string;
  HOST: string;
  PORT: number;
  LOG_LEVEL: string;
  STORAGE_MODE: 'memory' | 'postgres';
  DATABASE_URL: string;
  APP_VERSION: string;
  APP_COMMIT_SHA: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(source.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  const storageMode = source.STORAGE_MODE ?? 'memory';
  if (storageMode !== 'memory' && storageMode !== 'postgres') {
    throw new Error('STORAGE_MODE must be either memory or postgres');
  }

  return {
    NODE_ENV: source.NODE_ENV ?? 'development',
    HOST: source.HOST ?? '0.0.0.0',
    PORT: port,
    LOG_LEVEL: source.LOG_LEVEL ?? 'info',
    STORAGE_MODE: storageMode,
    DATABASE_URL:
      source.DATABASE_URL ??
      'postgres://eventflow:eventflow@localhost:5439/eventflow',
    APP_VERSION: source.APP_VERSION ?? '1.0.0',
    APP_COMMIT_SHA:
      source.APP_COMMIT_SHA || source.RENDER_GIT_COMMIT || 'unknown',
  };
}
