import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app';
import { catalog, openingCash, products, type Command, type Envelope, type Game, type Journal, type Outcome, type Stock } from '../src/model';

function harness(databasePath = ':memory:') {
  const app = createApp({ databasePath, staticRoot: null });
  const game = async () => (await app.inject('/api/game')).json<Game>();
  const post = (payload: Envelope) => app.inject({ method: 'POST', url: '/api/commands', payload });
  const act = async (command: Command, expected = 200) => {
    const reply = await post({ id: randomUUID(), version: (await game()).version, command });
    assert.equal(reply.statusCode, expected, reply.body);
    return reply.json<{ outcome: Outcome; game: Game; code?: string }>();
  };
  const journal = async (query = '') => (await app.inject('/api/operations' + query)).json<Journal>();
  return { app, game, post, act, journal };
}

type Harness = ReturnType<typeof harness>;

async function enableRestocks(h: Harness, storeId: number) {
  for (const product of catalog) {
    await h.act({ type: 'rule', productId: product.id, storeId, enabled: true, threshold: 3, batch: 8 });
  }
}

async function reconcile(h: Harness, snapshot: Game) {
  const first = await h.journal();
  let cash = openingCash;
  const stock = new Map<string, number>();
  for (let page = Math.ceil(first.count / 50); page >= 1; page -= 1) {
    const { rows } = await h.journal('?page=' + page);
    for (const row of rows.toReversed()) {
      cash += row.cashChange;
      assert.ok(cash >= 0);
      if (row.productId) {
        const key = row.storeId + '/' + row.productId;
        const next = (stock.get(key) ?? 0) + row.stockChange;
        assert.ok(next >= 0);
        stock.set(key, next);
      }
    }
  }
  assert.equal(cash, snapshot.cash);
  assert.equal(first.closingCash, cash);
  assert.equal(first.count, snapshot.operationCount);
  for (const row of snapshot.stock) assert.equal(row.quantity, stock.get(row.storeId + '/' + row.productId) ?? 0);
}

test('учёт: покупка, продажа, вывод денег и отказ без частичной записи', async t => {
  const h = harness();
  t.after(() => h.app.close());
  assert.equal((await h.game()).cash, openingCash);
  const customer = await h.act({ type: 'customer', storeId: 1 });
  const productId = customer.game.pending!.productId;
  assert.equal((await h.act({ type: 'closeDay' }, 409)).code, 'PENDING_CUSTOMER');
  const lost = await h.act({ type: 'serve' });
  assert.equal(lost.game.lost, 1);
  assert.equal(lost.game.operationCount, 0);
  assert.equal((await h.act({ type: 'buy', productId, storeId: 1, quantity: 999 }, 409)).code, 'INSUFFICIENT_FUNDS');
  assert.equal((await h.game()).cash, openingCash);
  await h.act({ type: 'customer', storeId: 1 });
  const requested = (await h.game()).pending!.productId;
  const { cost, price } = products[requested];
  await h.act({ type: 'buy', productId: requested, storeId: 1, quantity: 4 });
  await h.act({ type: 'serve' });
  await h.act({ type: 'payout', amount: 125 });
  const game = await h.game();
  assert.equal(game.cash, openingCash - 4 * cost + price - 125);
  assert.equal(game.totals.sales, 1);
  assert.equal(game.totals.payout, 125);
  assert.equal((await h.journal('?type=sale')).count, 1);
  assert.equal((await h.journal('?search=' + encodeURIComponent(products[requested].name.toUpperCase()))).count, 2);
  assert.equal((await h.journal('?search=absent')).count, 0);
  const inventory = (await h.app.inject('/api/inventory?availability=in&storeId=1')).json<Stock[]>();
  assert.deepEqual(inventory.map(row => [row.productId, row.quantity]), [[requested, 3]]);
  await reconcile(h, game);
});

test('серверная валидация, повтор команды и конкурирующие изменения сохранения', async t => {
  const h = harness();
  t.after(() => h.app.close());
  const command: Command = { type: 'buy', storeId: 1, productId: 'bread', quantity: 2 };
  const id = randomUUID();
  const version = (await h.game()).version;
  const original = { id, version, command };
  const competing = { id: randomUUID(), version, command };
  const [accepted, conflict] = await Promise.all([h.post(original), h.post(competing)]);
  assert.equal(accepted.statusCode, 200);
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.json().code, 'STALE_STATE');
  assert.deepEqual((await h.post(original)).json().outcome, accepted.json().outcome);
  assert.equal((await h.post({ ...original, command: { ...command, quantity: 3 } })).json().code, 'COMMAND_ID_USED');
  assert.equal((await h.game()).operationCount, 1);
  assert.equal((await h.post({ id: randomUUID(), version: 1, command: { ...command, quantity: 0 } })).statusCode, 400);
  assert.equal((await h.app.inject('/api/operations?from=3&to=2')).statusCode, 400);
});

test('при нехватке денег автозакупка сообщает о пропуске и сохраняет правило', async t => {
  const h = harness();
  t.after(() => h.app.close());
  await h.act({ type: 'payout', amount: openingCash - 100 });
  const result = await h.act({ type: 'rule', productId: 'bread', storeId: 1, enabled: true, threshold: 3, batch: 8 });
  assert.match(result.outcome.warnings[0], /не хватило денег/);
  const bread = result.game.stock.find(row => row.productId === 'bread');
  assert.equal(bread?.rule.enabled, true);
  assert.equal(bread?.quantity, 0);
  assert.equal(result.game.cash, 100);
  assert.equal(result.game.operationCount, 1);
});

test('симуляция, оба расширения, автозакупка, вес спроса и сверка большой выборки', async t => {
  const h = harness();
  t.after(() => h.app.close());
  assert.equal((await h.act({ type: 'expand' }, 409)).code, 'SALES_REQUIRED');
  await enableRestocks(h, 1);
  const early = await h.act({ type: 'simulate', days: 1 });
  assert.equal(early.outcome.batch?.sales, 20);
  assert.equal(early.game.day, 2);
  const weights = early.game.demand;
  assert.equal(weights.reduce((sum, row) => sum + row.requests, 0), 20);
  assert.ok(weights.some(row => row.weight !== row.previous));
  for (const row of weights) assert.ok(Math.abs(row.weight - (.75 / 6 + .25 * row.requests / 20)) < 1e-10);
  assert.equal((await h.act({ type: 'expand' })).game.stage, 2);
  await h.act({ type: 'simulate', days: 1 });
  const network = await h.act({ type: 'expand' });
  assert.equal(network.game.stage, 3);
  assert.equal(network.game.stores.length, 2);
  await enableRestocks(h, 2);
  const batch = await h.act({ type: 'simulate', days: 30 });
  assert.ok(batch.outcome.batch!.operations >= 500);
  assert.ok(batch.outcome.batch!.restocks > 0);
  assert.equal(batch.game.day, 33);
  await reconcile(h, batch.game);
  const period = await h.journal('?from=3&to=5');
  assert.equal(period.openingCash + period.totals.cashChange, period.closingCash);
  const second = await h.journal('?storeId=2');
  assert.ok(second.count > 0 && second.rows.every(row => row.storeId === 2));
  assert.equal(second.rows.length, 50);
  const reset = (await h.act({ type: 'resetDemand', storeId: 1 })).game;
  assert.ok(reset.demand.filter(row => row.storeId === 1).every(row => row.weight === 1 / 6 && row.sampleDay === null));
  assert.deepEqual(reset.demand.filter(row => row.storeId === 2), batch.game.demand.filter(row => row.storeId === 2));
  assert.equal(reset.operationCount, batch.game.operationCount);
});

test('файл SQLite сохраняет состояние, незакрытого покупателя и квитанцию команды', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'shop-network-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'shop.sqlite');
  const first = harness(filename);
  const receipt: Envelope = { id: randomUUID(), version: 0, command: { type: 'buy', storeId: 1, productId: 'milk', quantity: 5 } };
  const accepted = await first.post(receipt);
  assert.equal(accepted.statusCode, 200);
  await first.act({ type: 'customer', storeId: 1 });
  const before = await first.game();
  await first.app.close();
  const second = harness(filename);
  try {
    assert.deepEqual(await second.game(), before);
    assert.deepEqual((await second.post(receipt)).json().outcome, accepted.json().outcome);
    assert.equal((await second.game()).operationCount, 1);
    await second.act({ type: 'serve' });
  } finally {
    await second.app.close();
  }
});
