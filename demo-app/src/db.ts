import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const SEED_PRODUCTS = [
  { sku: 'BAG-001', name: 'Travel Backpack', priceCents: 49900, stock: 25 },
  { sku: 'LGT-002', name: 'Bike Light', priceCents: 19900, stock: 40 },
  { sku: 'BOT-003', name: 'Water Bottle', priceCents: 12950, stock: 60 },
  { sku: 'JKT-004', name: 'Rain Jacket', priceCents: 89900, stock: 10 },
  { sku: 'CAP-005', name: 'Running Cap', priceCents: 15000, stock: 0 },
];

export const hashPassword = (password: string, salt = crypto.randomBytes(8).toString('hex')) =>
  `${salt}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 32);
  return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0)
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  subtotal_cents INTEGER NOT NULL,
  vat_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PLACED',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  PRIMARY KEY (order_id, product_id)
);`;

export function openDb(file: string, { reset = false } = {}): DatabaseSync {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (reset) for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  seed(db);
  return db;
}

export function seed(db: DatabaseSync) {
  const insertProduct = db.prepare(
    'INSERT INTO products (sku, name, price_cents, stock) VALUES (?, ?, ?, ?) ON CONFLICT(sku) DO UPDATE SET name=excluded.name, price_cents=excluded.price_cents, stock=excluded.stock',
  );
  for (const p of SEED_PRODUCTS) insertProduct.run(p.sku, p.name, p.priceCents, p.stock);
  const insertUser = db.prepare('INSERT OR IGNORE INTO users (username, email, password_hash, locked) VALUES (?, ?, ?, ?)');
  insertUser.run('standard_user', 'standard@example.test', hashPassword('Secret123!'), 0);
  insertUser.run('locked_user', 'locked@example.test', hashPassword('Secret123!'), 1);
}
