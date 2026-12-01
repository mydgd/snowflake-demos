/**
 * What-if demand & inventory simulation on top of the Snowflake ML forecast.
 * Pure functions so the browser can recompute on every slider move.
 */

export type Levers = {
  price: number; // fractional price change, e.g. -0.1
  promoDepth: number; // fractional discount during the promo window
  promoDays: number; // promo window length from day 1
  marketing: number; // fractional marketing spend uplift
  shock: number; // external demand shock (weather, event, competitor), fractional
  supplierDelay: number; // extra days before inbound stock lands
  horizon: number; // days simulated
};

export const BASE_LEVERS: Levers = { price: 0, promoDepth: 0, promoDays: 14, marketing: 0, shock: 0, supplierDelay: 0, horizon: 60 };

export type Econ = { price: number; cost: number; elasticity: number; lead_time: number };
export type Stock = { on_hand: number; on_order: number; safety: number };

export type DayResult = {
  d: string;
  base: number;
  demand: number;
  sold: number;
  lost: number;
  inv: number;
  baseInv: number;
  lo: number;
  hi: number;
};

export type Summary = {
  demand: number;
  sold: number;
  lost: number;
  revenue: number;
  margin: number;
  lostRevenue: number;
  fillRate: number;
  stockoutDay: number | null;
};

export function simulate(
  fc: { d: string; units: number; lo: number; hi: number }[],
  econ: Econ,
  stock: Stock,
  lv: Levers,
): { days: DayResult[]; scenario: Summary; baseline: Summary } {
  const horizon = fc.slice(0, lv.horizon);
  const e = Math.min(-0.2, econ.elasticity || -1.5);
  const priceEff = Math.pow(1 + lv.price, e);
  const promoEff = 1 + Math.abs(e) * lv.promoDepth;
  // Diminishing returns on marketing spend.
  const mktEff = 1 + 0.6 * (1 - Math.exp(-2.2 * lv.marketing));
  const shockEff = 1 + lv.shock;
  const lead = Math.round(econ.lead_time || 7);

  // Supply plan is built on the baseline forecast: on-order lands after lead time,
  // then a weekly replenishment equal to the next week's baseline demand.
  const arrivals = (delay: number) => {
    const a = new Array(horizon.length).fill(0);
    const first = lead + delay;
    if (first < a.length) a[first] += stock.on_order;
    for (let day = first; day < a.length; day += 7) {
      a[day] += horizon.slice(day, day + 7).reduce((s, x) => s + x.units, 0);
    }
    return a;
  };

  const run = (scn: boolean) => {
    const arr = arrivals(scn ? lv.supplierDelay : 0);
    let inv = stock.on_hand;
    const out = { demand: 0, sold: 0, lost: 0, revenue: 0, margin: 0, lostRevenue: 0, stockoutDay: null as number | null, series: [] as { demand: number; sold: number; lost: number; inv: number }[] };
    horizon.forEach((f, i) => {
      const onPromo = scn && lv.promoDepth > 0 && i < lv.promoDays;
      const demand = scn ? f.units * priceEff * mktEff * shockEff * (onPromo ? promoEff : 1) : f.units;
      const unitPrice = econ.price * (scn ? 1 + lv.price : 1) * (onPromo ? 1 - lv.promoDepth : 1);
      inv += arr[i];
      const sold = Math.min(inv, demand);
      const lost = demand - sold;
      inv -= sold;
      if (lost > demand * 0.02 && out.stockoutDay === null) out.stockoutDay = i + 1;
      out.demand += demand;
      out.sold += sold;
      out.lost += lost;
      out.revenue += sold * unitPrice;
      out.margin += sold * (unitPrice - econ.cost);
      out.lostRevenue += lost * unitPrice;
      out.series.push({ demand, sold, lost, inv });
    });
    return out;
  };

  const b = run(false);
  const s = run(true);
  const days: DayResult[] = horizon.map((f, i) => ({
    d: f.d,
    base: f.units,
    lo: f.lo,
    hi: f.hi,
    demand: s.series[i].demand,
    sold: s.series[i].sold,
    lost: s.series[i].lost,
    inv: s.series[i].inv,
    baseInv: b.series[i].inv,
  }));
  const sum = (r: typeof b): Summary => ({
    demand: r.demand,
    sold: r.sold,
    lost: r.lost,
    revenue: r.revenue,
    margin: r.margin,
    lostRevenue: r.lostRevenue,
    fillRate: r.demand ? r.sold / r.demand : 1,
    stockoutDay: r.stockoutDay,
  });
  return { days, scenario: sum(s), baseline: sum(b) };
}

export const PRESETS: { id: string; label: string; blurb: string; levers: Partial<Levers> }[] = [
  { id: 'base', label: 'Baseline', blurb: 'ML forecast as-is', levers: {} },
  { id: 'blitz', label: 'Holiday blitz', blurb: '25% off for 10 days + marketing push', levers: { promoDepth: 0.25, promoDays: 10, marketing: 0.2 } },
  { id: 'price', label: 'Price +8%', blurb: 'Pass supplier cost inflation to shelf', levers: { price: 0.08 } },
  { id: 'supply', label: 'Supply shock', blurb: 'Port delay adds 10 days to inbound', levers: { supplierDelay: 10 } },
  { id: 'heat', label: 'Heatwave / viral', blurb: 'External demand +30%', levers: { shock: 0.3 } },
];
