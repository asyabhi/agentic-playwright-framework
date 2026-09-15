import { z } from 'zod';

/** API contracts for the demo shop. Tests validate every response against these. */
export const ErrorBody = z.object({ error: z.string().min(1) }).strict();

export const Product = z
  .object({
    id: z.number().int().positive(),
    sku: z.string().regex(/^[A-Z]{3}-\d{3,10}$/),
    name: z.string().min(1),
    priceCents: z.number().int().nonnegative(),
    stock: z.number().int().nonnegative(),
    inStock: z.boolean(),
  })
  .strict()
  .refine((p) => p.inStock === p.stock > 0, 'inStock must match stock');
export const ProductList = z.array(Product);

export const User = z.object({ id: z.number().int(), username: z.string(), email: z.string().email() }).strict();
export const LoginResponse = z.object({ token: z.string().regex(/^[a-f0-9]{48}$/), user: User }).strict();

const Money = z.number().int().nonnegative();

export const Cart = z
  .object({
    items: z.array(z.object({ product: Product, quantity: z.number().int().positive(), lineTotalCents: Money }).strict()),
    itemCount: z.number().int().nonnegative(),
    subtotalCents: Money,
    vatCents: Money,
    totalCents: Money,
  })
  .strict();

export const Order = z
  .object({
    id: z.number().int().positive(),
    status: z.enum(['PLACED', 'SHIPPED', 'CANCELLED']),
    customer: z.object({ firstName: z.string(), lastName: z.string(), postalCode: z.string() }).strict(),
    items: z.array(
      z
        .object({ productId: z.number().int(), name: z.string(), quantity: z.number().int().positive(), unitPriceCents: Money })
        .strict(),
    ),
    subtotalCents: Money,
    vatCents: Money,
    totalCents: Money,
    createdAt: z.string(),
  })
  .strict();
export const OrderList = z.array(Order);

export type ProductT = z.infer<typeof Product>;
export type CartT = z.infer<typeof Cart>;
export type OrderT = z.infer<typeof Order>;
