import { HttpClient } from './http-client';
import * as S from './schemas';

export interface Credentials {
  username: string;
  password: string;
}

export interface CheckoutDetails {
  firstName: string;
  lastName: string;
  postalCode: string;
}

/** Domain client for the demo shop API. Low-level calls stay available via get/post/request. */
export class ShopApi extends HttpClient {
  async login(creds: Credentials) {
    const res = await this.post('/auth/login', { body: creds, schema: S.LoginResponse });
    this.setToken(res.body.token);
    return res.body;
  }

  products(sort?: 'name' | 'price_asc' | 'price_desc') {
    return this.get('/products', { query: sort ? { sort } : undefined, schema: S.ProductList }).then((r) => r.body);
  }

  async productBySku(sku: string) {
    const p = (await this.products()).find((x) => x.sku === sku);
    if (!p) throw new Error(`No product with SKU ${sku}`);
    return p;
  }

  cart() {
    return this.get('/cart', { schema: S.Cart }).then((r) => r.body);
  }

  addToCart(productId: number, quantity = 1) {
    return this.post('/cart/items', { body: { productId, quantity }, expectStatus: 201, schema: S.Cart }).then((r) => r.body);
  }

  placeOrder(details: CheckoutDetails) {
    return this.post('/orders', { body: details, expectStatus: 201, schema: S.Order }).then((r) => r.body);
  }

  order(id: number) {
    return this.get(`/orders/${id}`, { schema: S.Order }).then((r) => r.body);
  }

  orders() {
    return this.get('/orders', { schema: S.OrderList }).then((r) => r.body);
  }

  /** Test hook: create a product owned by one test. */
  createProduct(p: { sku: string; name: string; priceCents: number; stock?: number }) {
    return this.post('/test/products', { body: p, expectStatus: 201, schema: S.Product }).then((r) => r.body);
  }

  /** Test hook: create a user (only in environments with testHooks enabled). */
  createUser(user: Credentials & { email: string; locked?: boolean }) {
    return this.post('/test/users', { body: user, expectStatus: 201, schema: S.User }).then((r) => r.body);
  }
}
