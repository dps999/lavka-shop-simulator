import { z } from 'zod';
import { products, type ProductId } from '../src/model';

const storeId = z.number().int().positive();
const productId = z.custom<ProductId>(value => typeof value === 'string' && Object.hasOwn(products, value));
const quantity = z.number().int().min(1).max(999);
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('buy'), storeId, productId, quantity }),
  z.object({ type: z.literal('customer'), storeId }),
  z.object({ type: z.literal('serve') }),
  z.object({ type: z.literal('closeDay') }),
  z.object({ type: z.literal('simulate'), days: z.union([z.literal(1), z.literal(7), z.literal(30)]) }),
  z.object({ type: z.literal('payout'), amount: z.number().int().min(1).max(100_000_000) }),
  z.object({ type: z.literal('expand') }),
  z.object({ type: z.literal('rule'), storeId, productId, enabled: z.boolean(), threshold: z.number().int().min(0).max(999), batch: quantity }),
  z.object({ type: z.literal('resetDemand'), storeId }),
]);
export type Command = z.infer<typeof commandSchema>;
export const envelopeSchema = z.object({ id: z.uuid(), version: z.number().int().nonnegative(), command: commandSchema });
export type Envelope = z.infer<typeof envelopeSchema>;
