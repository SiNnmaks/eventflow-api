export interface AppEnv {
  nodeEnv: string;
  host: string;
  port: number;
  logLevel: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const port = Number(source.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return {
    nodeEnv: source.NODE_ENV ?? 'development',
    host: source.HOST ?? '0.0.0.0',
    port,
    logLevel: source.LOG_LEVEL ?? 'info',
  };
}
