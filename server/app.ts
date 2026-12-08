import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { catalog, operationTypes } from '../src/model';
import { envelopeSchema } from './commands';
import { openDatabase } from './database';
import { GameError, ShopGame } from './game';

const positiveInteger = z.coerce.number().int().min(1).max(1_000_000);
const inventoryQuery = z.object({
  storeId: positiveInteger.optional(),
  search: z.string().max(80).optional(),
  availability: z.enum(['in', 'out']).optional(),
});
const journalQuery = z.object({
  storeId: positiveInteger.optional(),
  search: z.string().max(80).optional(),
  type: z.enum(operationTypes).optional(),
  from: positiveInteger.optional(),
  to: positiveInteger.optional(),
  page: positiveInteger.optional(),
}).refine(query => !query.from || !query.to || query.from <= query.to);

export function createApp({ databasePath, seed, logger = false, staticRoot = resolve('dist') }: {
  databasePath: string; seed?: number; logger?: boolean; staticRoot?: string | null;
}) {
  const db = openDatabase(databasePath, seed);
  const game = new ShopGame(db);
  const app = Fastify({ logger, bodyLimit: 16_384 });
  app.addHook('onClose', () => db.close());
  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    if (request.method !== 'POST') return;
    const origin = request.headers.origin;
    const loopback = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.host);
    const sameOrigin = loopback && origin === 'http://' + request.host;
    if (origin && !sameOrigin && origin !== 'http://127.0.0.1:5173') {
      throw new GameError('INVALID_ORIGIN', 'Запрос должен исходить из открытой игры.', 403);
    }
    if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
      throw new GameError('INVALID_CONTENT_TYPE', 'Действие нужно отправить в JSON.', 415);
    }
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof GameError) return reply.code(error.status).send({ code: error.code, message: error.message });
    if (error instanceof z.ZodError) {
      return reply.code(400).send({ code: 'INVALID_INPUT', message: 'Проверьте значения и попробуйте снова.' });
    }
    if (typeof error === 'object' && error && 'statusCode' in error && typeof error.statusCode === 'number' && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ code: 'INVALID_REQUEST', message: 'Сервер не смог обработать запрос.' });
    }
    request.log.error(error);
    return reply.code(500).send({ code: 'SERVER_ERROR', message: 'Сохранение недоступно. Попробуйте ещё раз.' });
  });

  app.get('/api/game', () => game.getGame());
  app.get('/api/inventory', request => game.getInventory(inventoryQuery.parse(request.query)));
  app.get('/api/operations', request => {
    const { search, ...query } = journalQuery.parse(request.query);
    const term = search?.toLocaleLowerCase('ru').trim();
    const productIds = term
      ? catalog.filter(product => product.name.toLocaleLowerCase('ru').includes(term)).map(product => product.id)
      : undefined;
    return game.getJournal({ ...query, productIds });
  });
  app.post('/api/commands', request => {
    const outcome = game.execute(envelopeSchema.parse(request.body));
    return { outcome, game: game.getGame() };
  });
  if (staticRoot && existsSync(resolve(staticRoot, 'index.html'))) {
    app.register(fastifyStatic, { root: staticRoot });
  }
  return app;
}
