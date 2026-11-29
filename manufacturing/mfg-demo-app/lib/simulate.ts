/**
 * What-if engine for the Forecast Lab. Pure functions, no I/O.
 * Demand = ML forecast x demand lever. Capacity = demonstrated weekday capacity x calendar factor x line speed,
 * plus weekend shifts, minus machine-failure risk (grows with postponed maintenance) and raw-material starvation
 * (when a supplier delay outlasts the plant's days of cover). Unmet demand rolls into a backlog.
 */

export type Levers = {
  demandPct: number; // -30 .. +40
  speedPct: number; // -20 .. +20
  maintDelayDays: number; // 0 .. 30
  supplierDelayDays: number; // 0 .. 21
  saturdayShift: boolean;
  sundayShift: boolean;
  scrapPts: number; // -2 .. +5 percentage points
};

export const BASE_LEVERS: Levers = {
  demandPct: 0,
  speedPct: 0,
  maintDelayDays: 0,
  supplierDelayDays: 0,
  saturdayShift: false,
  sundayShift: false,
  scrapPts: 0,
};

export const PRESETS: { id: string; label: string; levers: Partial<Levers> }[] = [
  { id: 'surge', label: 'Export order surge', levers: { demandPct: 25 } },
  { id: 'postpone', label: 'Postpone maintenance 3 weeks', levers: { maintDelayDays: 21 } },
  { id: 'supplier', label: 'Steel supplier delay', levers: { supplierDelayDays: 14 } },
  { id: 'recover', label: 'Recovery plan', levers: { demandPct: 25, saturdayShift: true, sundayShift: true, speedPct: 5 } },
];

export type LineInput = {
  cap_weekday: number;
  min_health: number;
  max_fail: number | null;
  min_cover: number | null;
  unit_value: number | null;
};
export type DayInput = { d: string; dow: number; factor: number; fc: number; lo: number; hi: number };
export type DayOut = { d: string; demand: number; capacity: number; baseCapacity: number; output: number; backlog: number; shortfall: number; fc: number; lo: number; hi: number };

export function simulate(days: DayInput[], lines: LineInput[], lv: Levers) {
  const capW = lines.reduce((s, l) => s + (l.cap_weekday || 0), 0);
  // Machine risk: worst failure probability across the selected lines, weighted by capacity share
  const risk = lines.reduce((s, l) => s + (l.cap_weekday || 0) * (l.max_fail ?? (100 - l.min_health) / 100), 0) / (capW || 1);
  const cover = Math.min(...lines.map((l) => l.min_cover ?? 30));
  const unitValue = lines.reduce((s, l) => s + (l.cap_weekday || 0) * (l.unit_value ?? 0), 0) / (capW || 1);
  const scrap = lv.scrapPts / 100;

  let backlog = 0;
  const out: DayOut[] = days.map((d, i) => {
    let factor = d.factor;
    const isSat = d.dow === 6 && d.factor > 0;
    const isSun = d.dow === 7;
    if (lv.saturdayShift && isSat) factor = Math.max(factor, 0.8);
    if (lv.sundayShift && isSun) factor = 0.5;
    const base = capW * d.factor;
    let cap = capW * factor * (1 + lv.speedPct / 100);
    // Postponed maintenance: after the delay, an unplanned breakdown takes out part of the capacity
    if (lv.maintDelayDays > 0 && i >= lv.maintDelayDays * 0.5) cap *= 1 - Math.min(0.35, risk * (lv.maintDelayDays / 14) * 0.35);
    // Supplier delay: starvation once the shortest raw-material cover runs out, until the late delivery lands
    if (lv.supplierDelayDays > 0 && i >= cover && i < cover + lv.supplierDelayDays) cap *= 0.45;
    // Higher speed costs quality; scrap lever adds directly
    const goodShare = 1 - scrap - Math.max(0, lv.speedPct) * 0.0015;
    const demand = d.fc * (1 + lv.demandPct / 100);
    const need = demand + backlog;
    const output = Math.min(need, cap * goodShare);
    backlog = need - output;
    return { d: d.d, demand, capacity: cap * goodShare, baseCapacity: base, output, backlog, shortfall: Math.max(0, demand - output), fc: d.fc, lo: d.lo, hi: d.hi };
  });

  const demand = out.reduce((s, o) => s + o.demand, 0);
  const output = out.reduce((s, o) => s + o.output, 0);
  const capacity = out.reduce((s, o) => s + o.capacity, 0);
  const firstBacklog = out.find((o) => o.backlog > o.demand * 0.5 && o.demand > 0)?.d ?? null;
  return {
    days: out,
    demand,
    output,
    capacity,
    utilization: capacity ? demand / capacity : 0,
    serviceLevel: demand ? output / demand : 1,
    endBacklog: backlog,
    lostValue: backlog * unitValue,
    firstBacklog,
    risk,
    cover,
  };
}
