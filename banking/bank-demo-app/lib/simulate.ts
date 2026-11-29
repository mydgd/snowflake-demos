/**
 * What-if simulation on top of the Snowflake ML forecasts. Pure functions so the browser can recompute on every slider move.
 *   simulateCash     — ATM network: cash demand vs loaded cash and CIT deliveries → served / declined withdrawals, cash-out day, idle-cash cost
 *   simulateProduct  — product category: policy rate, pricing, campaigns, competitor → transactions, new accounts, fee income, NII
 */

export type Fc = { d: string; units: number; lo: number; hi: number }[];

/* ---------------- ATM cash ---------------- */

export type CashLevers = {
  shock: number; // demand shock (bayram, payday, festival) fractional
  digital: number; // shift from cash to card/QR payments, fractional reduction of cash demand
  citDelay: number; // extra days before every CIT delivery lands
  cycle: number; // days between scheduled CIT visits
  loadPct: number; // load each visit to this share of capacity
  horizon: number;
};
export const BASE_CASH: CashLevers = { shock: 0, digital: 0, citDelay: 0, cycle: 2, loadPct: 0.85, horizon: 30 };

export type CashEcon = { capacity: number; lead_time: number; policy_rate: number; atms: number };
export type CashStock = { on_hand: number; on_order: number; safety: number };

export type CashDay = { d: string; base: number; demand: number; sold: number; lost: number; inv: number; baseInv: number; lo: number; hi: number };
export type CashSummary = { demand: number; served: number; declined: number; serviceLevel: number; idleCost: number; deliveries: number; cashOutDay: number | null };

export function simulateCash(fc: Fc, econ: CashEcon, stock: CashStock, lv: CashLevers, base: CashLevers = BASE_CASH) {
  const horizon = fc.slice(0, lv.horizon);
  const lead = Math.max(1, Math.round(econ.lead_time || 1));
  const dailyRate = (econ.policy_rate || 31) / 100 / 365;

  const run = (p: CashLevers, scn: boolean) => {
    let inv = stock.on_hand;
    const out = { demand: 0, served: 0, declined: 0, idleCost: 0, deliveries: 0, cashOutDay: null as number | null, series: [] as { demand: number; sold: number; lost: number; inv: number }[] };
    // Cash already ordered lands after the lead time; scheduled CIT visits top the network up to the load target.
    const arrive = new Array(horizon.length).fill(0);
    const visit = new Array(horizon.length).fill(false);
    if (lead + p.citDelay < horizon.length) arrive[lead + p.citDelay] += stock.on_order;
    for (let v = 0; v < horizon.length; v += Math.max(1, p.cycle)) {
      const landing = v + lead + p.citDelay;
      if (landing < horizon.length) visit[landing] = true;
    }
    horizon.forEach((f, i) => {
      inv = Math.min(econ.capacity, inv + arrive[i]);
      if (visit[i]) {
        inv = Math.max(inv, econ.capacity * p.loadPct);
        out.deliveries += 1;
      }
      const demand = scn ? f.units * (1 + p.shock) * (1 - p.digital) : f.units;
      const served = Math.min(inv, demand);
      const declined = demand - served;
      inv -= served;
      if (declined > demand * 0.02 && out.cashOutDay === null) out.cashOutDay = i + 1;
      out.demand += demand;
      out.served += served;
      out.declined += declined;
      out.idleCost += inv * dailyRate;
      out.series.push({ demand, sold: served, lost: declined, inv });
    });
    return out;
  };

  const b = run(base, false);
  const s = run(lv, true);
  const days: CashDay[] = horizon.map((f, i) => ({
    d: f.d, base: f.units, lo: f.lo, hi: f.hi,
    demand: s.series[i].demand, sold: s.series[i].sold, lost: s.series[i].lost, inv: s.series[i].inv, baseInv: b.series[i].inv,
  }));
  const sum = (r: typeof b): CashSummary => ({
    demand: r.demand, served: r.served, declined: r.declined, serviceLevel: r.demand ? r.served / r.demand : 1,
    idleCost: r.idleCost, deliveries: r.deliveries, cashOutDay: r.cashOutDay,
  });
  return { days, scenario: sum(s), baseline: sum(b) };
}

export const CASH_PRESETS: { id: string; label: string; blurb: string; levers: Partial<CashLevers> }[] = [
  { id: 'base', label: 'Baseline', blurb: 'ML forecast as-is, CIT every 2 days', levers: {} },
  { id: 'bayram', label: 'Bayram rush', blurb: 'Cash demand +45% (holiday eve)', levers: { shock: 0.45 } },
  { id: 'strike', label: 'CIT disruption', blurb: 'Every delivery lands 1 day late', levers: { citDelay: 1 } },
  { id: 'lean', label: 'Lean cash', blurb: 'Load to 60% and visit every 3 days to cut idle cash', levers: { loadPct: 0.6, cycle: 3 } },
  { id: 'digital', label: 'QR / card push', blurb: '20% of cash moves to digital payments', levers: { digital: 0.2 } },
];

/* ---------------- Product demand ---------------- */

export type ProductLevers = {
  rate: number; // policy rate change in percentage points
  pricing: number; // fee / spread change, fractional
  campaign: number; // marketing campaign intensity, fractional
  competitor: number; // competitor offer share-steal, fractional
  horizon: number;
};
export const BASE_PRODUCT: ProductLevers = { rate: 0, pricing: 0, campaign: 0, competitor: 0, horizon: 60 };

export type ProductEcon = {
  fee: number; ticket: number; rate: number; elasticity: number; new_ratio: number; fee_per_txn: number; nii_per_txn: number; policy_rate: number;
};
export type ProductDay = { d: string; base: number; demand: number; lo: number; hi: number; revenue: number; baseRevenue: number };
export type ProductSummary = { transactions: number; newAccounts: number; fees: number; nii: number; revenue: number };

export function simulateProduct(fc: Fc, econ: ProductEcon, lv: ProductLevers) {
  const horizon = fc.slice(0, lv.horizon);
  // Elasticity is per policy-rate point (same as the data generator): loans negative, deposits positive.
  const rateEff = Math.max(0.3, 1 + (econ.elasticity || -1) * lv.rate / 100);
  const priceEff = Math.pow(1 + lv.pricing, -0.6);
  const campEff = 1 + 0.6 * (1 - Math.exp(-2.2 * lv.campaign));
  const compEff = 1 - lv.competitor;
  // NII per transaction moves with the rate: a cut squeezes lending yield (passthrough ~60%), widens deposit cost savings.
  const baseNii = econ.nii_per_txn || 0;
  const niiShift = econ.rate ? (lv.rate * 0.6) / econ.rate : 0;
  // Deposits carry negative NII (interest expense), so the same shift makes a cut cheaper and a hike costlier.
  const niiPerTxn = baseNii * (1 + niiShift);
  const feePerTxn = (econ.fee_per_txn || 0) * (1 + lv.pricing);

  const run = (scn: boolean) => {
    const o = { transactions: 0, newAccounts: 0, fees: 0, nii: 0, revenue: 0, series: [] as { demand: number; revenue: number }[] };
    horizon.forEach((f) => {
      const demand = scn ? f.units * rateEff * priceEff * campEff * compEff : f.units;
      const fees = demand * (scn ? feePerTxn : econ.fee_per_txn || 0);
      const nii = demand * (scn ? niiPerTxn : baseNii);
      o.transactions += demand;
      o.newAccounts += demand * (econ.new_ratio || 0);
      o.fees += fees;
      o.nii += nii;
      o.revenue += fees + nii;
      o.series.push({ demand, revenue: fees + nii });
    });
    return o;
  };
  const b = run(false);
  const s = run(true);
  const days: ProductDay[] = horizon.map((f, i) => ({
    d: f.d, base: f.units, lo: f.lo, hi: f.hi, demand: s.series[i].demand, revenue: s.series[i].revenue, baseRevenue: b.series[i].revenue,
  }));
  const sum = (r: typeof b): ProductSummary => ({ transactions: r.transactions, newAccounts: r.newAccounts, fees: r.fees, nii: r.nii, revenue: r.revenue });
  return { days, scenario: sum(s), baseline: sum(b) };
}

export const PRODUCT_PRESETS: { id: string; label: string; blurb: string; levers: Partial<ProductLevers> }[] = [
  { id: 'base', label: 'Baseline', blurb: 'ML forecast as-is, policy rate flat', levers: {} },
  { id: 'cut', label: 'Rate cut −250 bp', blurb: 'Central bank cuts 2.5 points', levers: { rate: -2.5 } },
  { id: 'hike', label: 'Rate hike +500 bp', blurb: 'Emergency tightening of 5 points', levers: { rate: 5 } },
  { id: 'campaign', label: 'Campaign blitz', blurb: 'Big multi-channel campaign + 10% lower fees', levers: { campaign: 0.35, pricing: -0.1 } },
  { id: 'rival', label: 'Rival offer', blurb: 'Competitor steals 12% of demand', levers: { competitor: 0.12 } },
];
