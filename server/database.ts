import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { catalog, openingCash } from '../src/model';

export const defaultSeed = 524287;

export function openDatabase(path: string, seed = defaultSeed) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  if (db.prepare('PRAGMA user_version').get()?.user_version === 0) migrate(db, seed);
  return db;
}

function migrate(db: DatabaseSync, seed: number) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE products (id TEXT PRIMARY KEY, sort_order INTEGER NOT NULL);
      CREATE TABLE stores (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        started_day INTEGER NOT NULL DEFAULT 0,
        demand_reset_after INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE game (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        day INTEGER NOT NULL DEFAULT 1 CHECK(day > 0),
        cash INTEGER NOT NULL CHECK(cash >= 0),
        stage INTEGER NOT NULL DEFAULT 1 CHECK(stage BETWEEN 1 AND 3),
        version INTEGER NOT NULL DEFAULT 0,
        rng INTEGER NOT NULL,
        pending_store INTEGER REFERENCES stores(id),
        pending_product TEXT REFERENCES products(id),
        CHECK ((pending_store IS NULL) = (pending_product IS NULL))
      );
      CREATE TABLE inventory (
        store_id INTEGER REFERENCES stores(id),
        product_id TEXT REFERENCES products(id),
        quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
        enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0, 1)),
        threshold INTEGER NOT NULL DEFAULT 3 CHECK(threshold >= 0),
        batch INTEGER NOT NULL DEFAULT 8 CHECK(batch > 0),
        weight REAL NOT NULL DEFAULT (1.0 / 6),
        previous REAL NOT NULL DEFAULT (1.0 / 6),
        requests INTEGER NOT NULL DEFAULT 0,
        sample_day INTEGER,
        PRIMARY KEY (store_id, product_id)
      ) WITHOUT ROWID;
      CREATE TABLE operations (
        id INTEGER PRIMARY KEY,
        day INTEGER NOT NULL,
        store_id INTEGER NOT NULL REFERENCES stores(id),
        type TEXT NOT NULL CHECK(type IN ('delivery', 'sale', 'payout', 'expansion')),
        product_id TEXT REFERENCES products(id),
        quantity INTEGER NOT NULL,
        unit_price INTEGER,
        stock_change INTEGER NOT NULL,
        cash_change INTEGER NOT NULL,
        source TEXT NOT NULL CHECK(source IN ('manual', 'simulation', 'automation'))
      );
      CREATE INDEX operations_by_day ON operations(day, id);
      CREATE INDEX operations_by_store ON operations(store_id, id);
      CREATE INDEX operations_by_product ON operations(product_id, id);
      CREATE TABLE requests (
        id INTEGER PRIMARY KEY,
        day INTEGER NOT NULL,
        store_id INTEGER NOT NULL REFERENCES stores(id),
        product_id TEXT NOT NULL REFERENCES products(id),
        fulfilled INTEGER NOT NULL CHECK(fulfilled IN (0, 1))
      );
      CREATE INDEX requests_by_store_day ON requests(store_id, day);
      CREATE TABLE command_receipts (id TEXT PRIMARY KEY, payload TEXT NOT NULL, result TEXT NOT NULL);
    `);
    const productInsert = db.prepare('INSERT INTO products VALUES (?, ?)');
    catalog.forEach((product, index) => productInsert.run(product.id, index));
    db.prepare('INSERT INTO game(id, cash, rng) VALUES (1, ?, ?)').run(openingCash, seed >>> 0);
    addStore(db, 1, 'Лавка у дома');
    db.exec('PRAGMA user_version = 1; COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function addStore(db: DatabaseSync, id: number, name: string) {
  db.prepare('INSERT INTO stores(id, name) VALUES (?, ?)').run(id, name);
  db.prepare('INSERT INTO inventory(store_id, product_id) SELECT ?, id FROM products').run(id);
}
