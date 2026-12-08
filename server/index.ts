import { resolve } from 'node:path';
import { createApp } from './app';

const app = createApp({ databasePath: process.env.SHOP_DB_PATH ?? resolve('data/game.sqlite'), logger: true });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close(); });
}

try {
  await app.listen({ host: '127.0.0.1', port: 3100 });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
