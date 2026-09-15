import { faker } from '@faker-js/faker';
import type { CheckoutDetails, Credentials } from '../api/shop-api';

/** Reproducible data per test: set FAKER_SEED to replay a failing run's data. */
export function seedFaker(testId: string) {
  const base = process.env.FAKER_SEED ? Number(process.env.FAKER_SEED) : Date.now();
  let h = base;
  for (const c of testId) h = (h * 31 + c.charCodeAt(0)) | 0;
  faker.seed(Math.abs(h));
  return Math.abs(h);
}

let counter = 0;
const unique = () => `${process.pid.toString(36)}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const build = {
  user(overrides: Partial<Credentials & { email: string; locked: boolean }> = {}) {
    const id = unique();
    return {
      username: `u_${id}`,
      email: `qa+${id}@example.test`,
      password: `Pw!${faker.string.alphanumeric(10)}`,
      locked: false,
      ...overrides,
    };
  },

  /**
   * A product owned by one test, so stock and order assertions never race with
   * other tests. Priced above the seeded catalogue so "cheapest" lookups stay stable.
   */
  product(overrides: Partial<{ sku: string; name: string; priceCents: number; stock: number }> = {}) {
    const n = faker.number.int({ min: 10_000_000, max: 99_999_999 });
    return {
      sku: `TST-${n}`,
      name: `${faker.commerce.productAdjective()} ${faker.commerce.product()} ${n}`,
      priceCents: faker.number.int({ min: 1000, max: 5000 }) * 100,
      stock: 20,
      ...overrides,
    };
  },

  /** South African checkout details (4-digit postal codes). */
  checkout(overrides: Partial<CheckoutDetails> = {}): CheckoutDetails {
    return {
      firstName: faker.person.firstName(),
      lastName: faker.person.lastName(),
      postalCode: faker.helpers.arrayElement(['2196', '0181', '8001', '4001', '6001']),
      ...overrides,
    };
  },
};

export type BuiltUser = ReturnType<typeof build.user>;
