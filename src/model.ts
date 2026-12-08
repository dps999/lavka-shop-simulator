export const catalog = [
  { id: 'bread', name: 'Хлеб', icon: '🍞', group: 'Выпечка', cost: 180, price: 320 },
  { id: 'milk', name: 'Молоко', icon: '🥛', group: 'Молочное', cost: 230, price: 390 },
  { id: 'apple', name: 'Яблоки', icon: '🍎', group: 'Фрукты', cost: 120, price: 240 },
  { id: 'water', name: 'Вода', icon: '💧', group: 'Напитки', cost: 90, price: 190 },
  { id: 'coffee', name: 'Кофе', icon: '☕', group: 'Напитки', cost: 290, price: 520 },
  { id: 'cookies', name: 'Печенье', icon: '🍪', group: 'Сладости', cost: 160, price: 300 },
] as const;
export type ProductId = (typeof catalog)[number]['id'];
export const products = Object.fromEntries(catalog.map(product => [product.id, product])) as Record<ProductId, (typeof catalog)[number]>;
export const openingCash = 15_000;
export const milestones = [
  { stage: 1, title: 'Ларёк', sales: 0, cost: 0 },
  { stage: 2, title: 'Магазин', sales: 12, cost: 2_000 },
  { stage: 3, title: 'Торговая сеть', sales: 50, cost: 4_000 },
] as const;
export type Stage = (typeof milestones)[number]['stage'];
export type Store = { id: number; name: string };
export type Rule = { enabled: boolean; threshold: number; batch: number };
export type Stock = { storeId: number; productId: ProductId; quantity: number; rule: Rule };
export type Demand = { storeId: number; productId: ProductId; weight: number; previous: number; requests: number; sampleDay: number | null };
export type Summary = { revenue: number; purchases: number; expansion: number; payout: number; sales: number; cashChange: number };
export type Game = {
  day: number;
  cash: number;
  stage: Stage;
  version: number;
  stores: Store[];
  pending: { storeId: number; productId: ProductId } | null;
  today: Record<number, number>;
  stock: Stock[];
  demand: Demand[];
  totals: Summary;
  todayTotals: Summary;
  operationCount: number;
  lost: number;
};
export const operationTypes = ['delivery', 'sale', 'payout', 'expansion'] as const;
export type OperationType = (typeof operationTypes)[number];
export type Operation = {
  id: number; day: number; storeId: number; type: OperationType; productId: ProductId | null;
  quantity: number; unitPrice: number | null; stockChange: number; cashChange: number; source: 'manual' | 'simulation' | 'automation';
};
export type Journal = { rows: Operation[]; count: number; totals: Summary; openingCash: number; closingCash: number };
export type Outcome = {
  message: string;
  warnings: string[];
  batch?: { days: number; sales: number; lost: number; restocks: number; operations: number };
};

export type { Command, Envelope } from '../server/commands';
