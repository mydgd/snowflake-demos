/**
 * What-if engine for the Forecast Lab. Pure functions, no I/O.
 * Baseline = ML forecast of daily orders and revenue. Levers change it:
 *  - Discount lowers the price but lifts orders through the revenue-weighted category price elasticity;
 *    gross margin falls because cost per item does not change.
 *  - Campaign spend changes traffic with diminishing returns (log curve) and ramps in over a week.
 *  - Push volume lifts sessions, but heavy push fatigues shoppers (unsubscribes) over 30 days.
 *  - A product release lifts conversion from day 7 (e.g. rolling out the One-Page Checkout winner everywhere).
 *  - Extra checkout latency costs ~1.2% conversion per 100 ms.
 *  - A checkout outage on day 5 wipes that share of the day's orders and churns a slice of shoppers.
 *  - A competitor promo takes 8% of orders for 14 days.
 */

export type Levers = {
  discountPct: number; // 0 .. 40
  campaignPct: number; // -50 .. +100
  pushPct: number; // -50 .. +100
  releasePct: number; // 0 .. 10 conversion uplift
  latencyMs: number; // 0 .. 800 extra p95
  outageHours: number; // 0 .. 12
  competitor: boolean;
};

export const BASE_LEVERS: Levers = { discountPct: 0, campaignPct: 0, pushPct: 0, releasePct: 0, latencyMs: 0, outageHours: 0, competitor: false };

export const PRESETS: { id: string; label: string; levers: Partial<Levers> }[] = [
  { id: 'sale', label: 'Sitewide 25% sale + campaign', levers: { discountPct: 25, campaignPct: 50 } },
  { id: 'spend', label: 'Double campaign spend', levers: { campaignPct: 100 } },
  { id: 'checkout', label: 'Ship One-Page Checkout everywhere', levers: { releasePct: 6 } },
  { id: 'push', label: 'Aggressive push calendar', levers: { pushPct: 80 } },
  { id: 'latency', label: 'Checkout latency incident (+400 ms)', levers: { latencyMs: 400 } },
  { id: 'outage', label: 'Payments outage (4 h) + competitor promo', levers: { outageHours: 4, competitor: true } },
];

export type Base = {
  spend_day: number;
  paid_signups_day: number;
  cac: number;
  margin_pct: number;
  elasticity: number;
  median_orders: number;
  /** Checkout capacity ÷ typical peak-hour load (1.5 = 50% headroom). */
  cap_ratio: number;
};
export type DayInput = { d: string; orders: number; revenue: number; ord_lo: number; ord_hi: number; rev_lo: number; rev_hi: number };
export type DayOut = DayInput & { simOrders: number; simRevenue: number; simMargin: number; baseMargin: number; mktCost: number };

export function simulate(days: DayInput[], base: Base, lv: Levers) {
  const d = lv.discountPct / 100;
  const e = Math.abs(base.elasticity || 1.4);
  const orderLift = 1 + e * d;
  const priceMult = 1 - d;
  const m = base.margin_pct || 0.35;
  const marginShare = d > 0 ? Math.max(-0.2, (m - d) / (1 - d)) : m;
  const s = lv.campaignPct / 100;
  const p = lv.pushPct / 100;
  const latencyConv = Math.max(0.5, 1 - 0.012 * (lv.latencyMs / 100));
  const outageChurn = lv.outageHours * 0.003;

  const out: DayOut[] = days.map((x, i) => {
    const ramp = Math.min(1, (i + 1) / 7);
    const traffic = (1 + 0.22 * Math.log(1 + Math.max(-0.5, s)) * ramp) * (1 + 0.06 * p - (p > 0 ? 0.025 * p * Math.min(1, i / 30) : 0));
    const conv = (i >= 7 ? 1 + lv.releasePct / 100 : 1) * latencyConv * (lv.competitor && i < 14 ? 0.92 : 1);
    const churn = lv.outageHours > 0 && i >= 5 ? 1 - outageChurn : 1;
    const outage = lv.outageHours > 0 && i === 5 ? 1 - lv.outageHours / 24 : 1;
    const k = traffic * conv * churn * outage * orderLift;
    const simOrders = x.orders * k;
    const simRevenue = x.revenue * k * priceMult;
    return { ...x, simOrders, simRevenue, simMargin: simRevenue * marginShare, baseMargin: x.revenue * m, mktCost: base.spend_day * (1 + s) };
  });

  const sum = (key: keyof DayOut) => out.reduce((acc, o) => acc + Number(o[key]), 0);
  const first30 = out.slice(1, 31);
  const peakSim = Math.max(...first30.map((o) => o.simOrders), 0);
  const peakBase = Math.max(...first30.map((o) => o.orders), 0);
  // Peak checkout utilisation: peak-day orders (+15% safety) over a typical day, scaled by today's capacity headroom.
  const util = (peak: number) => (base.median_orders && base.cap_ratio ? (peak * 1.15) / base.median_orders / base.cap_ratio : null);
  const baseMkt = base.spend_day * days.length;
  const mktCost = sum('mktCost');
  return {
    days: out,
    baseRevenue: sum('revenue'),
    revenue: sum('simRevenue'),
    baseOrders: sum('orders'),
    orders: sum('simOrders'),
    baseMargin: sum('baseMargin'),
    margin: sum('simMargin'),
    baseMkt,
    mktCost,
    contribution: sum('simMargin') - mktCost,
    baseContribution: sum('baseMargin') - baseMkt,
    peakUtil: util(peakSim),
    basePeakUtil: util(peakBase),
    peakDay: first30.find((o) => o.simOrders === peakSim)?.d ?? null,
  };
}
