import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite';
import {
  catalog, milestones, openingCash, products,
  type Command, type Demand, type Envelope, type Game, type Journal, type Operation, type OperationType,
  type Outcome, type ProductId, type Stage, type Stock, type Store, type Summary,
} from '../src/model';
import { addStore } from './database';

export class GameError extends Error {
  constructor(public code: string, message: string, public status = 409) {
    super(message);
  }
}

type GameRow = { day: number; cash: number; stage: Stage; version: number; rng: number; pending_store: number | null; pending_product: ProductId | null };
type InventoryRow = { store_id: number; product_id: ProductId; quantity: number; enabled: number; threshold: number; batch: number; weight: number; previous: number; requests: number; sample_day: number | null };
type StatsQuery = { storeId?: number; productIds?: ProductId[]; type?: OperationType; from?: number; to?: number; page?: number };
type LogEntry = Omit<Operation, 'id'>;

export class ShopGame {
  private statements = new Map<string, StatementSync>();

  constructor(private readonly db: DatabaseSync) {}

  private statement(sql: string) {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private state() {
    return this.statement('SELECT * FROM game WHERE id = 1').get() as GameRow;
  }

  private stores() {
    return this.statement('SELECT id, name FROM stores ORDER BY id').all() as Store[];
  }

  private inventoryRows() {
    return this.statement(`
      SELECT inventory.* FROM inventory JOIN products ON products.id = product_id
      ORDER BY store_id, products.sort_order
    `).all() as InventoryRow[];
  }

  private inventoryRow(storeId: number, productId: ProductId) {
    const row = this.statement('SELECT * FROM inventory WHERE store_id = ? AND product_id = ?').get(storeId, productId);
    if (!row) throw new GameError('STORE_MISSING', 'Точка не найдена.', 404);
    return row as InventoryRow;
  }

  private stockRow(row: InventoryRow): Stock {
    return {
      storeId: row.store_id,
      productId: row.product_id,
      quantity: row.quantity,
      rule: { enabled: Boolean(row.enabled), threshold: row.threshold, batch: row.batch },
    };
  }

  getInventory(filters: { storeId?: number; search?: string; availability?: 'in' | 'out' } = {}): Stock[] {
    const search = filters.search?.toLocaleLowerCase('ru').trim();
    return this.inventoryRows()
      .filter(row => !filters.storeId || row.store_id === filters.storeId)
      .filter(row => !search || products[row.product_id].name.toLocaleLowerCase('ru').includes(search))
      .filter(row => !filters.availability || (filters.availability === 'in' ? row.quantity > 0 : row.quantity === 0))
      .map(row => this.stockRow(row));
  }

  private totals(where = '', args: SQLInputValue[] = []): Summary {
    return this.statement(`
      SELECT coalesce(sum(CASE WHEN type = 'sale' THEN cash_change END), 0) AS revenue,
        -coalesce(sum(CASE WHEN type = 'delivery' THEN cash_change END), 0) AS purchases,
        -coalesce(sum(CASE WHEN type = 'expansion' THEN cash_change END), 0) AS expansion,
        -coalesce(sum(CASE WHEN type = 'payout' THEN cash_change END), 0) AS payout,
        coalesce(sum(CASE WHEN type = 'sale' THEN quantity END), 0) AS sales,
        coalesce(sum(cash_change), 0) AS cashChange
      FROM operations ${where}
    `).get(...args) as Summary;
  }

  getJournal(filters: StatsQuery): Journal {
    const clauses: string[] = [];
    const args: SQLInputValue[] = [];
    if (filters.storeId) { clauses.push('store_id = ?'); args.push(filters.storeId); }
    if (filters.productIds) {
      if (filters.productIds.length === 0) clauses.push('0');
      else {
        clauses.push(`product_id IN (${filters.productIds.map(() => '?').join(', ')})`);
        args.push(...filters.productIds);
      }
    }
    if (filters.type) { clauses.push('type = ?'); args.push(filters.type); }
    if (filters.from) { clauses.push('day >= ?'); args.push(filters.from); }
    if (filters.to) { clauses.push('day <= ?'); args.push(filters.to); }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
    const count = this.statement(`SELECT count(*) AS count FROM operations ${where}`).get(...args)?.count as number;
    const rows = this.statement(`
      SELECT id, day, store_id AS storeId, type, product_id AS productId, quantity, unit_price AS unitPrice,
        stock_change AS stockChange, cash_change AS cashChange, source
      FROM operations ${where} ORDER BY id DESC LIMIT 50 OFFSET ?
    `).all(...args, ((filters.page ?? 1) - 1) * 50) as Operation[];
    const opening = openingCash + this.totals('WHERE day < ?', [filters.from ?? 1]).cashChange;
    const closing = openingCash + this.totals('WHERE day <= ?', [filters.to ?? this.state().day]).cashChange;
    return { rows, count, totals: this.totals(where, args), openingCash: opening, closingCash: closing };
  }

  getGame(): Game {
    const state = this.state();
    const inventory = this.inventoryRows();
    const demand: Demand[] = inventory.map(row => ({
      storeId: row.store_id, productId: row.product_id, weight: row.weight,
      previous: row.previous, requests: row.requests, sampleDay: row.sample_day,
    }));
    const todayRows = this.statement('SELECT store_id, count(*) AS total FROM requests WHERE day = ? GROUP BY store_id').all(state.day);
    return {
      day: state.day, cash: state.cash, stage: state.stage, version: state.version, stores: this.stores(),
      pending: state.pending_store !== null && state.pending_product !== null
        ? { storeId: state.pending_store, productId: state.pending_product } : null,
      today: Object.fromEntries(todayRows.map(row => [row.store_id, row.total])),
      stock: inventory.map(row => this.stockRow(row)), demand,
      totals: this.totals(), todayTotals: this.totals('WHERE day = ?', [state.day]),
      operationCount: this.statement('SELECT count(*) AS count FROM operations').get()?.count as number,
      lost: this.statement('SELECT count(*) AS count FROM requests WHERE fulfilled = 0').get()?.count as number,
    };
  }

  execute(envelope: Envelope): Outcome {
    const { id, version, command } = envelope;
    const payload = JSON.stringify({ version, command });
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.statement('SELECT payload, result FROM command_receipts WHERE id = ?').get(id);
      if (previous) {
        if (previous.payload !== payload) throw new GameError('COMMAND_ID_USED', 'Этот идентификатор уже использован для другого действия.');
        this.db.exec('COMMIT');
        return JSON.parse(previous.result as string) as Outcome;
      }
      if (this.state().version !== version) throw new GameError('STALE_STATE', 'Сохранение обновилось. Проверьте текущее состояние и повторите действие.');
      const result = this.apply(command);
      this.statement('UPDATE game SET version = version + 1 WHERE id = 1').run();
      this.statement('INSERT INTO command_receipts VALUES (?, ?, ?)').run(id, payload, JSON.stringify(result));
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private apply(command: Command): Outcome {
    const state = this.state();
    const warnings = new Set<string>();
    const message = (text: string): Outcome => ({ message: text, warnings: [...warnings] });
    switch (command.type) {
      case 'buy':
        this.deliver(state.day, command.storeId, command.productId, command.quantity, 'manual');
        return message(`Поставка принята · ${products[command.productId].name}, ${command.quantity} шт.`);
      case 'customer':
        this.ensureNoCustomer(state);
        this.ensureStore(command.storeId);
        if (this.dailyCount(state.day, command.storeId) >= this.dayLimit(state.stage)) {
          throw new GameError('DAY_LIMIT', 'Все покупатели этой точки обслужены. Закройте день, чтобы продолжить.');
        }
        this.startDay(state.day, command.storeId, warnings);
        this.statement('UPDATE game SET pending_store = ?, pending_product = ? WHERE id = 1')
          .run(command.storeId, this.selectProduct(command.storeId));
        return message('Покупатель подошёл к прилавку.');
      case 'serve': {
        const { pending_store: storeId, pending_product: productId } = state;
        if (storeId === null || productId === null) throw new GameError('NO_CUSTOMER', 'У прилавка пока нет покупателя.');
        const sold = this.serve(state.day, storeId, productId, 'manual', warnings);
        this.statement('UPDATE game SET pending_store = NULL, pending_product = NULL WHERE id = 1').run();
        return message(sold ? `Продажа проведена · ${products[productId].name}` : `Потерянный спрос · ${products[productId].name} закончились`);
      }
      case 'closeDay':
        this.ensureNoCustomer(state);
        this.closeDay(state.day);
        return message(`День ${state.day} завершён.`);
      case 'simulate':
        this.ensureNoCustomer(state);
        return this.simulate(state, command.days, warnings);
      case 'payout':
        if (state.cash < command.amount) throw new GameError('INSUFFICIENT_FUNDS', 'В кассе недостаточно денег для вывода.');
        this.record({ day: state.day, storeId: 1, type: 'payout', productId: null, quantity: 0, unitPrice: null, stockChange: 0, cashChange: -command.amount, source: 'manual' });
        return message('Деньги выведены владельцу.');
      case 'expand': {
        this.ensureNoCustomer(state);
        const next = milestones.find(item => item.stage === state.stage + 1);
        if (!next) throw new GameError('MAX_STAGE', 'Торговая сеть уже открыта.');
        if (this.totals().sales < next.sales) throw new GameError('SALES_REQUIRED', `Для расширения нужно ${next.sales} продаж.`);
        if (state.cash < next.cost) throw new GameError('INSUFFICIENT_FUNDS', 'В кассе недостаточно денег для расширения.');
        const storeId = next.stage === 3 ? 2 : 1;
        if (next.stage === 3) addStore(this.db, storeId, 'Лавка у парка');
        this.record({ day: state.day, storeId, type: 'expansion', productId: null, quantity: 0, unitPrice: null, stockChange: 0, cashChange: -next.cost, source: 'manual' });
        this.statement('UPDATE game SET stage = ? WHERE id = 1').run(next.stage);
        return message(next.stage === 3 ? 'Вторая точка открылась!' : 'Ларёк вырос до магазина!');
      }
      case 'rule': {
        const before = this.inventoryRow(command.storeId, command.productId);
        this.statement('UPDATE inventory SET enabled = ?, threshold = ?, batch = ? WHERE store_id = ? AND product_id = ?')
          .run(Number(command.enabled), command.threshold, command.batch, command.storeId, command.productId);
        const changed = !before.enabled || before.threshold !== command.threshold || before.batch !== command.batch;
        if (command.enabled && changed) this.restock(state.day, command.storeId, command.productId, warnings);
        return message(command.enabled ? 'Правило автозакупки сохранено.' : 'Автозакупка отключена.');
      }
      case 'resetDemand':
        this.ensureStore(command.storeId);
        this.statement(`
          UPDATE stores SET demand_reset_after = (SELECT coalesce(max(id), 0) FROM requests) WHERE id = ?
        `).run(command.storeId);
        this.statement('UPDATE inventory SET weight = ?, previous = ?, requests = 0, sample_day = NULL WHERE store_id = ?')
          .run(1 / catalog.length, 1 / catalog.length, command.storeId);
        return message('Веса спроса возвращены к начальным.');
    }
  }

  private ensureStore(storeId: number) {
    if (!this.statement('SELECT 1 FROM stores WHERE id = ?').get(storeId)) {
      throw new GameError('STORE_MISSING', 'Точка не найдена.', 404);
    }
  }

  private ensureNoCustomer(state: GameRow) {
    if (state.pending_store !== null) throw new GameError('PENDING_CUSTOMER', 'Сначала обслужите покупателя у прилавка.');
  }

  private dayLimit(stage: Stage) {
    return stage === 1 ? 20 : 40;
  }

  private dailyCount(day: number, storeId: number) {
    return this.statement('SELECT count(*) AS total FROM requests WHERE day = ? AND store_id = ?').get(day, storeId)?.total as number;
  }

  private record(operation: LogEntry) {
    const { day, storeId, type, productId, quantity, unitPrice, stockChange, cashChange, source } = operation;
    this.statement('INSERT INTO operations(day, store_id, type, product_id, quantity, unit_price, stock_change, cash_change, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(day, storeId, type, productId, quantity, unitPrice, stockChange, cashChange, source);
    if (productId) {
      this.statement('UPDATE inventory SET quantity = quantity + ? WHERE store_id = ? AND product_id = ?')
        .run(stockChange, storeId, productId);
    }
    this.statement('UPDATE game SET cash = cash + ? WHERE id = 1').run(cashChange);
  }

  private deliver(day: number, storeId: number, productId: ProductId, quantity: number, source: LogEntry['source']) {
    this.inventoryRow(storeId, productId);
    const cost = products[productId].cost;
    if (this.state().cash < quantity * cost) {
      throw new GameError('INSUFFICIENT_FUNDS', 'В кассе недостаточно денег на всю поставку.');
    }
    this.record({ day, storeId, type: 'delivery', productId, quantity, unitPrice: cost, stockChange: quantity, cashChange: -quantity * cost, source });
  }

  private restock(day: number, storeId: number, productId: ProductId, warnings: Set<string>) {
    const row = this.inventoryRow(storeId, productId);
    if (!row.enabled || row.quantity > row.threshold) return;
    if (this.state().cash < row.batch * products[productId].cost) {
      const store = this.stores().find(item => item.id === storeId);
      warnings.add(`${store?.name} · ${products[productId].name}: на партию не хватило денег.`);
      return;
    }
    this.deliver(day, storeId, productId, row.batch, 'automation');
  }

  private startDay(day: number, storeId: number, warnings: Set<string>) {
    const started = this.statement('UPDATE stores SET started_day = ? WHERE id = ? AND started_day < ?').run(day, storeId, day);
    if (!started.changes) return;
    for (const product of catalog) this.restock(day, storeId, product.id, warnings);
  }

  private selectProduct(storeId: number) {
    const rng = (Math.imul(this.state().rng, 1664525) + 1013904223) >>> 0;
    this.statement('UPDATE game SET rng = ? WHERE id = 1').run(rng);
    let sample = rng / 4294967296;
    const distribution = this.statement(`
      SELECT inventory.product_id, weight FROM inventory JOIN products ON products.id = product_id
      WHERE store_id = ? ORDER BY products.sort_order
    `).all(storeId) as { product_id: ProductId; weight: number }[];
    for (const row of distribution) {
      sample -= row.weight;
      if (sample < 0) return row.product_id;
    }
    return catalog[catalog.length - 1].id;
  }

  private serve(day: number, storeId: number, productId: ProductId, source: 'manual' | 'simulation', warnings: Set<string>) {
    const fulfilled = this.inventoryRow(storeId, productId).quantity > 0;
    this.statement('INSERT INTO requests(day, store_id, product_id, fulfilled) VALUES (?, ?, ?, ?)')
      .run(day, storeId, productId, Number(fulfilled));
    if (fulfilled) {
      const price = products[productId].price;
      this.record({ day, storeId, type: 'sale', productId, quantity: 1, unitPrice: price, stockChange: -1, cashChange: price, source });
      this.restock(day, storeId, productId, warnings);
    }
    return fulfilled;
  }

  private closeDay(day: number) {
    for (const store of this.stores()) {
      const counts = this.statement(`
        SELECT product_id, count(*) AS total FROM requests
        WHERE store_id = ? AND day = ? AND id > (SELECT demand_reset_after FROM stores WHERE id = ?)
        GROUP BY product_id
      `).all(store.id, day, store.id) as { product_id: ProductId; total: number }[];
      const sampleSize = counts.reduce((total, row) => total + row.total, 0);
      if (sampleSize < 5) continue;
      for (const product of catalog) {
        const count = counts.find(row => row.product_id === product.id)?.total ?? 0;
        this.statement(`
          UPDATE inventory SET previous = weight, weight = 0.75 * weight + 0.25 * ?,
            requests = ?, sample_day = ? WHERE store_id = ? AND product_id = ?
        `).run(count / sampleSize, count, day, store.id, product.id);
      }
    }
    this.statement('UPDATE game SET day = day + 1 WHERE id = 1').run();
  }

  private simulate(state: GameRow, days: number, warnings: Set<string>): Outcome {
    const first = this.statement('SELECT coalesce(max(id), 0) AS id FROM operations').get()?.id as number;
    const stores = this.stores();
    let sales = 0;
    let lost = 0;
    for (let day = state.day; day < state.day + days; day += 1) {
      for (const store of stores) {
        this.startDay(day, store.id, warnings);
        const remaining = this.dayLimit(state.stage) - this.dailyCount(day, store.id);
        for (let customer = 0; customer < remaining; customer += 1) {
          if (this.serve(day, store.id, this.selectProduct(store.id), 'simulation', warnings)) sales += 1;
          else lost += 1;
        }
      }
      this.closeDay(day);
    }
    const counts = this.statement(`
      SELECT count(*) AS operations, count(CASE WHEN source = 'automation' THEN 1 END) AS restocks
      FROM operations WHERE id > ?
    `).get(first) as { operations: number; restocks: number };
    return { message: 'Симуляция завершена.', warnings: [...warnings], batch: { days, sales, lost, ...counts } };
  }
}
