import type { DbClient } from './db-client';

/** Named queries used by tests to verify what the UI/API wrote. Keep SQL out of specs. */
export class ShopDb {
  constructor(readonly client: DbClient) {}

  userByUsername(username: string) {
    return this.client.one<{ id: number; username: string; email: string; locked: number }>(
      'SELECT id, username, email, locked FROM users WHERE username = ?',
      [username],
    );
  }

  async stockOf(sku: string): Promise<number> {
    const row = await this.client.one<{ stock: number }>('SELECT stock FROM products WHERE sku = ?', [sku]);
    if (!row) throw new Error(`No product ${sku}`);
    return Number(row.stock);
  }

  orderById(id: number) {
    return this.client.one<{
      id: number;
      user_id: number;
      postal_code: string;
      subtotal_cents: number;
      vat_cents: number;
      total_cents: number;
      status: string;
    }>('SELECT * FROM orders WHERE id = ?', [id]);
  }

  orderItems(orderId: number) {
    return this.client.query<{ product_id: number; quantity: number; unit_price_cents: number }>(
      'SELECT product_id, quantity, unit_price_cents FROM order_items WHERE order_id = ? ORDER BY product_id',
      [orderId],
    );
  }

  async cartCount(userId: number): Promise<number> {
    const r = await this.client.one<{ n: number }>('SELECT COALESCE(SUM(quantity), 0) AS n FROM cart_items WHERE user_id = ?', [
      userId,
    ]);
    return Number(r?.n ?? 0);
  }

  async ordersFor(userId: number): Promise<number> {
    const r = await this.client.one<{ n: number }>('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?', [userId]);
    return Number(r?.n ?? 0);
  }

  /** Put stock back to a known value (for tests that need a specific stock level). */
  setStock(sku: string, stock: number) {
    return this.client.execute('UPDATE products SET stock = ? WHERE sku = ?', [stock, sku]);
  }

  /** Housekeeping for shared environments: drop products created by tests that were never ordered. */
  purgeUnusedTestProducts() {
    return this.client.execute(
      "DELETE FROM products WHERE sku LIKE 'TST-%' AND id NOT IN (SELECT product_id FROM order_items) AND id NOT IN (SELECT product_id FROM cart_items)",
    );
  }

  /** Remove a user and everything they own (cascades). */
  deleteUser(userId: number) {
    return this.client.execute('DELETE FROM users WHERE id = ?', [userId]);
  }
}
