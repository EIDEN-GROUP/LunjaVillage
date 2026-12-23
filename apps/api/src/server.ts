import { buildApp } from './app.js';
import { assertProductionConfig, env } from './env.js';

async function main(): Promise<void> {
  assertProductionConfig();
  const app = await buildApp();
  try {
    await app.listen({ port: env.apiPort, host: '127.0.0.1' });
    app.log.info(`Lunja API ready → http://localhost:${env.apiPort} (health: /healthz, api: /api/v1)`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info(`${signal} received — shutting down gracefully`);
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error(err);
      process.exit(1);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
