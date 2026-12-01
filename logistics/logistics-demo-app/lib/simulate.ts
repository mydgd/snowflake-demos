/**
 * What-if network simulation on top of the Snowflake ML parcel forecast.
 * Pure functions so the browser can recompute on every slider move.
 *
 * Demand side: volume surge (e.g. a shipper wins Black Friday), weather (hits Alpine/Pyrenees lanes hardest).
 * Supply side: driver shortage, Brenner/Alpine closure (mountain lanes re-routed = longer km, lost capacity),
 * SLA tightening (more Express = less consolidation), diesel price (cost per parcel).
 */

export type Levers = {
  surge: number; // fractional parcel volume change
  diesel: number; // fractional diesel price change
  driverShortage: number; // fraction of drivers unavailable
  weather: number; // 0..1 extra weather severity
  slaTight: number; // fraction of Standard volume upgraded to Express
  alpineClosure: number; // 0 = open, 1 = closed (Brenner / Fréjus)
  horizon: number; // days simulated
};

export const BASE_LEVERS: Levers = { surge: 0, diesel: 0, driverShortage: 0, weather: 0, slaTight: 0, alpineClosure: 0, horizon: 60 };

export const PRESETS: { id: string; label: string; levers: Partial<Levers> }[] = [
  { id: 'peak', label: 'Peak season +25%', levers: { surge: 0.25 } },
  { id: 'winter', label: 'Alpine winter storm', levers: { weather: 0.6, alpineClosure: 1 } },
  { id: 'drivers', label: 'Driver shortage', levers: { driverShortage: 0.15 } },
  { id: 'diesel', label: 'Diesel spike +30%', levers: { diesel: 0.3 } },
  { id: 'nextday', label: 'Next-day SLA push', levers: { slaTight: 0.4 } },
];

export type Econ = { rev_pp: number; cost_pp: number; otp: number; mountain_share: number; diesel: number };
export type Capacity = { sort_capacity: number; backlog: number; trucks: number; drivers: number; region_daily: number; share: number };

export type DayResult = { d: string; base: number; demand: number; handled: number; backlog: number; baseBacklog: number; capacity: number; lo: number; hi: number };

export type Summary = {
  demand: number;
  handled: number;
  backlogEnd: number;
  revenue: number;
  cost: number;
  margin: number;
  otp: number;
  extraTrucks: number;
  overflowDay: number | null;
};

const PARCELS_PER_TRUCK = 900;
const FUEL_SHARE_OF_COST = 0.32;

function run(
  fc: { d: string; parcels: number; lo: number; hi: number; weather: number | null }[],
  econ: Econ,
  cap: Capacity,
  lv: Levers,
): { days: Omit<DayResult, 'baseBacklog'>[]; summary: Summary } {
  const share = cap.share || 1;
  // Daily sort capacity available to this slice of the network, reduced by driver shortage and closures.
  const mountain = econ.mountain_share || 0;
  const supplyEff = (1 - lv.driverShortage * 0.9) * (1 - lv.alpineClosure * mountain * 0.45) * (1 - lv.weather * 0.08);
  const dailyCap = (cap.sort_capacity || 0) * share * supplyEff;
  let backlog = (cap.backlog || 0) * share;
  let demandSum = 0, handledSum = 0, revenue = 0, cost = 0, otpW = 0, overflowDay: number | null = null, peakGap = 0;
  const expressUplift = 1 + lv.slaTight * 0.35; // Express price premium on upgraded volume
  const costPp = (econ.cost_pp || 0) * (1 + FUEL_SHARE_OF_COST * lv.diesel) * (1 + lv.alpineClosure * mountain * 0.25) * (1 + lv.slaTight * 0.12);
  const days = fc.slice(0, lv.horizon).map((f, i) => {
    const demand = f.parcels * (1 + lv.surge) * (1 - lv.weather * 0.03);
    const weekend = new Date(`${f.d}T00:00:00Z`).getUTCDay() % 6 === 0;
    const capacity = dailyCap * (weekend ? 0.6 : 1);
    const workload = demand + backlog;
    const handled = Math.min(workload, capacity);
    backlog = workload - handled;
    if (backlog > capacity * 0.15 && overflowDay == null) overflowDay = i + 1;
    peakGap = Math.max(peakGap, demand - capacity);
    // On-time drops with weather, backlog and tighter SLAs.
    const otp = Math.max(0.5, (econ.otp || 0.93) - lv.weather * (0.04 + mountain * 0.3) - Math.min(0.25, backlog / Math.max(1, capacity) * 0.5) - lv.slaTight * 0.03);
    demandSum += demand;
    handledSum += handled;
    revenue += handled * (econ.rev_pp || 0) * (1 + lv.slaTight * (expressUplift - 1));
    cost += handled * costPp;
    otpW += otp * handled;
    return { d: f.d, base: f.parcels, demand, handled, backlog, capacity, lo: f.lo * (1 + lv.surge), hi: f.hi * (1 + lv.surge) };
  });
  return {
    days,
    summary: {
      demand: demandSum,
      handled: handledSum,
      backlogEnd: backlog,
      revenue,
      cost,
      margin: revenue - cost,
      otp: handledSum ? otpW / handledSum : 0,
      extraTrucks: Math.max(0, Math.ceil(peakGap / PARCELS_PER_TRUCK)),
      overflowDay,
    },
  };
}

export function simulate(
  fc: { d: string; parcels: number; lo: number; hi: number; weather: number | null }[],
  econ: Econ,
  cap: Capacity,
  lv: Levers,
): { days: DayResult[]; scenario: Summary; baseline: Summary } {
  const s = run(fc, econ, cap, lv);
  const b = run(fc, econ, cap, { ...BASE_LEVERS, horizon: lv.horizon });
  return {
    days: s.days.map((d, i) => ({ ...d, baseBacklog: b.days[i]?.backlog ?? 0 })),
    scenario: s.summary,
    baseline: b.summary,
  };
}
