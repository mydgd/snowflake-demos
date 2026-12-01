/**
 * Metric tree definition (Mixpanel-style): which metrics roll up into which, how each one is computed from the
 * additive daily sums returned by /api/tree, and how it is formatted. Every metric is a ratio of window sums,
 * so it gives the same answer for one day, a 7-day rolling point or a 90-day window.
 * Revenue = Sessions / day × days × Conversion × AOV, so the three level-2 drivers multiply back to the root.
 */

export type Sums = {
  revenue: number; orders: number; sessions: number; dau: number; signups: number; carts: number; checkouts: number;
  items: number; days: number; coh7: number; d7: number;
};
export const SUM_KEYS: (keyof Sums)[] = ['revenue', 'orders', 'sessions', 'dau', 'signups', 'carts', 'checkouts', 'items', 'days', 'coh7', 'd7'];

export type Fmt = 'money' | 'money2' | 'num' | 'pct' | 'pct2' | 'dec';
export type MetricDef = {
  id: string;
  label: string;
  parent: string | null;
  level: 1 | 2 | 3;
  fmt: Fmt;
  value: (s: Sums) => number | null;
  formula: string;
  description: string;
  source: string;
  /** Question sent to CoWork from the side panel. */
  ask: string;
  /** Cohort metrics need mature cohorts: the window ends this many days before the latest date. */
  lag?: number;
};

const div = (a: number, b: number) => (b ? a / b : null);

export const METRICS: MetricDef[] = [
  { id: 'revenue', label: 'Total Revenue', parent: null, level: 1, fmt: 'money', value: (s) => s.revenue,
    formula: 'sessions × conversion × AOV', description: 'All order revenue (GMV after discounts) in the period.', source: 'DAILY_KPIS.REVENUE_USD',
    ask: 'What drove revenue in the last 30 days: traffic, conversion or AOV? Compare with the previous 30 days.' },
  { id: 'sessions', label: 'Sessions / Day', parent: 'revenue', level: 2, fmt: 'num', value: (s) => div(s.sessions, s.days),
    formula: 'average daily sessions', description: 'Traffic: how many shopping sessions start on an average day.', source: 'DAILY_KPIS.SESSIONS',
    ask: 'How did daily sessions change by platform and region over the last 90 days?' },
  { id: 'conversion', label: 'Conversion Rate', parent: 'revenue', level: 2, fmt: 'pct2', value: (s) => div(s.orders, s.sessions),
    formula: 'orders ÷ sessions', description: 'Share of sessions that end in an order.', source: 'DAILY_KPIS.ORDERS',
    ask: 'What was the conversion rate by platform and country in the last 30 days?' },
  { id: 'aov', label: 'Average Order Value', parent: 'revenue', level: 2, fmt: 'money2', value: (s) => div(s.revenue, s.orders),
    formula: 'revenue ÷ orders', description: 'Basket size in dollars.', source: 'DAILY_KPIS',
    ask: 'What is AOV by category and country in the last 30 days?' },
  { id: 'dau', label: 'Daily Active Users', parent: 'sessions', level: 3, fmt: 'num', value: (s) => div(s.dau, s.days),
    formula: 'average daily distinct shoppers', description: 'How many signed-in shoppers visit on an average day.', source: 'DAILY_KPIS.DAU',
    ask: 'How did average DAU change by platform over the last 90 days?' },
  { id: 'signups', label: 'New Signups', parent: 'sessions', level: 3, fmt: 'num', value: (s) => s.signups,
    formula: 'organic + paid registrations', description: 'New shoppers entering the funnel — feeds future traffic.', source: 'DAILY_KPIS.SIGNUPS',
    ask: 'How many signups did each acquisition channel drive in the last 30 days and at what CAC?' },
  { id: 'd7', label: 'D7 Retention', parent: 'sessions', level: 3, fmt: 'pct', value: (s) => div(s.d7, s.coh7), lag: 8,
    formula: 'signups active on day 7 ÷ signups (cohorts ≥ 7 days old)', description: 'One-week return rate — the best early signal of repeat traffic.', source: 'USER_SUMMARY.RET_D7',
    ask: 'Show D7 retention by platform and acquisition channel for recent cohorts, and what the Onboarding Push test changed.' },
  { id: 'cart_rate', label: 'Add-to-Cart Rate', parent: 'conversion', level: 3, fmt: 'pct', value: (s) => div(s.carts, s.dau),
    formula: 'shoppers who added to cart ÷ DAU-days', description: 'Product discovery: how often a visit leads to a cart.', source: 'DAILY_KPIS.CART_USERS',
    ask: 'What is the add-to-cart rate by platform, and did the Personalised Home Feed test move it?' },
  { id: 'cart_to_checkout', label: 'Cart → Checkout', parent: 'conversion', level: 3, fmt: 'pct', value: (s) => div(s.checkouts, s.carts),
    formula: 'shoppers who began checkout ÷ shoppers with a cart', description: 'Cart abandonment is the inverse — shipping cost is the usual reason.', source: 'DAILY_KPIS.CHECKOUT_USERS',
    ask: 'Where do shoppers abandon the cart, and what did the Free Shipping Threshold test show?' },
  { id: 'checkout_to_order', label: 'Checkout → Order', parent: 'conversion', level: 3, fmt: 'pct', value: (s) => div(s.orders, s.checkouts),
    formula: 'orders ÷ shoppers who began checkout', description: 'Checkout completion — hurt by friction and payment errors.', source: 'DAILY_KPIS.ORDERS',
    ask: 'What is checkout completion by platform, how many checkout errors do we see, and what did the One-Page Checkout test change?' },
  { id: 'items_per_order', label: 'Items / Order', parent: 'aov', level: 3, fmt: 'dec', value: (s) => div(s.items, s.orders),
    formula: 'items ÷ orders', description: 'Basket depth — driven by bundles and recommendations.', source: 'DAILY_KPIS.ITEMS',
    ask: 'How many items per order do shoppers buy by category and platform?' },
  { id: 'price_per_item', label: 'Revenue / Item', parent: 'aov', level: 3, fmt: 'money2', value: (s) => div(s.revenue, s.items),
    formula: 'revenue ÷ items', description: 'Average selling price after discounts — falls during campaigns.', source: 'DAILY_KPIS',
    ask: 'How did the average price per item change during campaigns and shopping events in the last 90 days?' },
];

export const children = (id: string) => METRICS.filter((m) => m.parent === id);

export function addSums(rows: Partial<Sums>[]): Sums {
  const s = Object.fromEntries(SUM_KEYS.map((k) => [k, 0])) as Sums;
  for (const r of rows) for (const k of SUM_KEYS) s[k] += Number(r[k] ?? 0);
  return s;
}

/** Pearson correlation of two equal-length series, ignoring pairs with a missing value. */
export function corr(a: (number | null)[], b: (number | null)[]): number | null {
  const xs: number[] = [], ys: number[] = [];
  a.forEach((v, i) => { const w = b[i]; if (v != null && w != null && Number.isFinite(v) && Number.isFinite(w)) { xs.push(v); ys.push(w); } });
  if (xs.length < 10) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length, my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let sxy = 0, sxx = 0, syy = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

export const strength = (r: number | null) => (r == null ? 'Weak' : Math.abs(r) >= 0.6 ? 'Strong' : Math.abs(r) >= 0.3 ? 'Moderate' : 'Weak');
