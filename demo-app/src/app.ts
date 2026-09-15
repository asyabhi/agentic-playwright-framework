import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, openDb, verifyPassword } from './db';

export const VAT_RATE = 0.15;

type Row = Record<string, unknown>;
type AuthedRequest = Request & { userId?: number };

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const str = (v: unknown, field: string, { min = 1, max = 100 } = {}) => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max)
    throw new HttpError(400, `${field} must be a string of ${min}-${max} characters`);
  return v.trim();
};
const int = (v: unknown, field: string, { min = 1, max = 99 } = {}) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    throw new HttpError(400, `${field} must be an integer between ${min} and ${max}`);
  return v;
};

const productDto = (r: Row) => ({
  id: r.id as number,
  sku: r.sku as string,
  name: r.name as string,
  priceCents: r.price_cents as number,
  stock: r.stock as number,
  inStock: (r.stock as number) > 0,
});

export interface AppOptions {
  dbPath: string;
  resetDb?: boolean;
  /** Enables /api/test/* hooks. Never enable in production. */
  testHooks?: boolean;
  /** Artificial latency for performance-budget demos. */
  latencyMs?: number;
}

export function createApp(opts: AppOptions) {
  let db: DatabaseSync = openDb(opts.dbPath, { reset: opts.resetDb });
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Baseline security headers (checked by the security tests).
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
    );
    next();
  });
  if (opts.latencyMs) app.use((_req, _res, next) => void setTimeout(next, opts.latencyMs));

  const auth = (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const header = req.header('authorization') ?? '';
    const cookieToken = /(?:^|;\s*)session=([a-f0-9]+)/.exec(req.header('cookie') ?? '')?.[1];
    const token = header.startsWith('Bearer ') ? header.slice(7) : cookieToken;
    const row = token ? (db.prepare('SELECT user_id FROM sessions WHERE token = ?').get(token) as Row | undefined) : undefined;
    if (!row) return next(new HttpError(401, 'Authentication required'));
    req.userId = row.user_id as number;
    next();
  };

  const cartOf = (userId: number) => {
    const items = (
      db
        .prepare(
          `SELECT p.id, p.sku, p.name, p.price_cents, p.stock, c.quantity
           FROM cart_items c JOIN products p ON p.id = c.product_id
           WHERE c.user_id = ? ORDER BY p.id`,
        )
        .all(userId) as Row[]
    ).map((r) => ({
      product: productDto(r),
      quantity: r.quantity as number,
      lineTotalCents: (r.price_cents as number) * (r.quantity as number),
    }));
    const subtotalCents = items.reduce((s, i) => s + i.lineTotalCents, 0);
    const vatCents = Math.round(subtotalCents * VAT_RATE);
    return {
      items,
      itemCount: items.reduce((s, i) => s + i.quantity, 0),
      subtotalCents,
      vatCents,
      totalCents: subtotalCents + vatCents,
    };
  };

  const orderOf = (id: number, userId: number) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(id, userId) as Row | undefined;
    if (!o) throw new HttpError(404, 'Order not found');
    const items = db
      .prepare(
        'SELECT oi.product_id, oi.quantity, oi.unit_price_cents, p.name FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE order_id = ?',
      )
      .all(id) as Row[];
    return {
      id: o.id as number,
      status: o.status as string,
      customer: { firstName: o.first_name as string, lastName: o.last_name as string, postalCode: o.postal_code as string },
      items: items.map((i) => ({
        productId: i.product_id as number,
        name: i.name as string,
        quantity: i.quantity as number,
        unitPriceCents: i.unit_price_cents as number,
      })),
      subtotalCents: o.subtotal_cents as number,
      vatCents: o.vat_cents as number,
      totalCents: o.total_cents as number,
      createdAt: o.created_at as string,
    };
  };

  const api = express.Router();

  api.get('/health', (_req, res) => void res.json({ status: 'ok' }));

  api.post('/auth/login', (req, res) => {
    const username = str(req.body?.username, 'username');
    const password = str(req.body?.password, 'password');
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as Row | undefined;
    if (!user || !verifyPassword(password, user.password_hash as string))
      throw new HttpError(401, 'Invalid username or password');
    if (user.locked) throw new HttpError(403, 'This account is locked');
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id as number);
    res.cookie('session', token, { httpOnly: true, sameSite: 'strict', path: '/' });
    res.json({ token, user: { id: user.id, username: user.username, email: user.email } });
  });

  api.post('/auth/logout', auth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run((req as AuthedRequest).userId!);
    res.clearCookie('session').status(204).end();
  });

  api.get('/me', auth, (req, res) => {
    const u = db.prepare('SELECT id, username, email FROM users WHERE id = ?').get((req as AuthedRequest).userId!) as Row;
    res.json(u);
  });

  api.get('/products', (req, res) => {
    const sort = String(req.query.sort ?? 'name');
    const order = { name: 'name ASC', price_asc: 'price_cents ASC', price_desc: 'price_cents DESC' }[sort];
    if (!order) throw new HttpError(400, 'sort must be one of name, price_asc, price_desc');
    res.json((db.prepare(`SELECT * FROM products ORDER BY ${order}`).all() as Row[]).map(productDto));
  });

  api.get('/products/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
    if (!row) throw new HttpError(404, 'Product not found');
    res.json(productDto(row));
  });

  api.get('/cart', auth, (req, res) => void res.json(cartOf((req as AuthedRequest).userId!)));

  api.post('/cart/items', auth, (req, res) => {
    const userId = (req as AuthedRequest).userId!;
    const productId = int(req.body?.productId, 'productId', { max: 1_000_000 });
    const quantity = int(req.body?.quantity ?? 1, 'quantity');
    const product = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId) as Row | undefined;
    if (!product) throw new HttpError(404, 'Product not found');
    const existing = (
      db.prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?').get(userId, productId) as Row | undefined
    )?.quantity as number | undefined;
    if ((existing ?? 0) + quantity > (product.stock as number)) throw new HttpError(409, 'Not enough stock');
    db.prepare(
      'INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?) ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = quantity + excluded.quantity',
    ).run(userId, productId, quantity);
    res.status(201).json(cartOf(userId));
  });

  api.delete('/cart/items/:productId', auth, (req, res) => {
    const userId = (req as AuthedRequest).userId!;
    const r = db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(userId, Number(req.params.productId));
    if (r.changes === 0) throw new HttpError(404, 'Item not in cart');
    res.json(cartOf(userId));
  });

  api.post('/orders', auth, (req, res) => {
    const userId = (req as AuthedRequest).userId!;
    const firstName = str(req.body?.firstName, 'firstName', { max: 50 });
    const lastName = str(req.body?.lastName, 'lastName', { max: 50 });
    const postalCode = str(req.body?.postalCode, 'postalCode', { min: 4, max: 10 });
    if (!/^\d{4}$/.test(postalCode)) throw new HttpError(400, 'postalCode must be a 4-digit South African postal code');
    const cart = cartOf(userId);
    if (!cart.items.length) throw new HttpError(409, 'Cart is empty');

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const i of cart.items) {
        const r = db
          .prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
          .run(i.quantity, i.product.id, i.quantity);
        if (r.changes === 0) throw new HttpError(409, `Not enough stock for ${i.product.name}`);
      }
      const o = db
        .prepare(
          'INSERT INTO orders (user_id, first_name, last_name, postal_code, subtotal_cents, vat_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(userId, firstName, lastName, postalCode, cart.subtotalCents, cart.vatCents, cart.totalCents);
      const orderId = Number(o.lastInsertRowid);
      const addItem = db.prepare(
        'INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents) VALUES (?, ?, ?, ?)',
      );
      for (const i of cart.items) addItem.run(orderId, i.product.id, i.quantity, i.product.priceCents);
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
      db.exec('COMMIT');
      res.status(201).json(orderOf(orderId, userId));
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });

  api.get('/orders', auth, (req, res) => {
    const userId = (req as AuthedRequest).userId!;
    const ids = db.prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC').all(userId) as Row[];
    res.json(ids.map((r) => orderOf(r.id as number, userId)));
  });

  api.get('/orders/:id', auth, (req, res) => void res.json(orderOf(Number(req.params.id), (req as AuthedRequest).userId!)));

  if (opts.testHooks) {
    // Test-only endpoints: create users quickly, reset state.
    api.post('/test/users', (req, res) => {
      const username = str(req.body?.username, 'username');
      const email = str(req.body?.email, 'email');
      const password = str(req.body?.password, 'password', { min: 8 });
      const r = db
        .prepare('INSERT INTO users (username, email, password_hash, locked) VALUES (?, ?, ?, ?)')
        .run(username, email, hashPassword(password), req.body?.locked ? 1 : 0);
      res.status(201).json({ id: Number(r.lastInsertRowid), username, email });
    });
    api.post('/test/products', (req, res) => {
      const sku = str(req.body?.sku, 'sku', { max: 20 });
      const name = str(req.body?.name, 'name');
      const priceCents = int(req.body?.priceCents, 'priceCents', { min: 0, max: 100_000_000 });
      const stock = int(req.body?.stock ?? 10, 'stock', { min: 0, max: 100_000 });
      const r = db
        .prepare('INSERT INTO products (sku, name, price_cents, stock) VALUES (?, ?, ?, ?)')
        .run(sku, name, priceCents, stock);
      res.status(201).json(productDto(db.prepare('SELECT * FROM products WHERE id = ?').get(Number(r.lastInsertRowid)) as Row));
    });
    api.post('/test/reset', (_req, res) => {
      db.close();
      db = openDb(opts.dbPath, { reset: true });
      res.status(204).end();
    });
  }

  api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  app.use('/api', api);

  app.use(express.static(path.resolve(import.meta.dirname, '../public')));
  app.get('/{*path}', (_req, res) => res.sendFile(path.resolve(import.meta.dirname, '../public/index.html')));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    const e = err as Error & { code?: string; status?: number; type?: string };
    // body-parser errors carry their own 4xx status (malformed JSON, payload too large, ...).
    if (e.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Malformed JSON body' });
    if (typeof e.status === 'number' && e.status >= 400 && e.status < 500)
      return void res.status(e.status).json({ error: e.message });
    if (e.code === 'ERR_SQLITE_ERROR' && /UNIQUE/.test(e.message)) return void res.status(409).json({ error: 'Already exists' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, close: () => db.close() };
}
