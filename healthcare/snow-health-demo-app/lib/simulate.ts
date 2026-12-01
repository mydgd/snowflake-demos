/**
 * What-if engine for the Forecast Lab. Pure functions, no I/O, so the sliders respond instantly.
 * Demand levers scale the ML forecast; capacity levers change staffed beds and length of stay.
 * Occupied beds are anchored on today's bed state: beds(t) = occupied_now × (7-day avg admissions(t) / recent daily admissions) × LOS'/LOS.
 */
export type Levers = {
  flu: number; // flu severity multiplier on flu-sensitive demand, 0.5–2
  elective: number; // extra elective backlog released, 0–0.4
  heatwave: boolean; // +8% on emergency / geriatrics / cardiology demand
  staffing: number; // share of beds that can be staffed, 0.8–1.15
  losDelta: number; // change in average length of stay, days (−1.5 … +1)
  overflow: number; // extra overflow beds opened
};

export const DEFAULT_LEVERS: Levers = { flu: 1, elective: 0, heatwave: false, staffing: 1, losDelta: 0, overflow: 0 };

export const PRESETS: { id: string; label: string; levers: Partial<Levers> }[] = [
  { id: 'flu', label: 'Severe flu winter', levers: { flu: 1.8 } },
  { id: 'elective', label: 'Elective catch-up', levers: { elective: 0.3 } },
  { id: 'strike', label: 'Staff shortage', levers: { staffing: 0.85 } },
  { id: 'discharge', label: 'Faster discharge', levers: { losDelta: -0.8 } },
  { id: 'plan', label: 'Winter plan', levers: { flu: 1.6, losDelta: -0.6, overflow: 40, staffing: 1.05 } },
];

export type Base = {
  capacity: number;
  occupied: number;
  nurses: number;
  recent_daily: number;
  los: number;
  rev_per_case: number;
  margin_pct: number;
  flu_share: number;
  elective_share: number;
  heat_share: number;
};

export type Day = { d: string; forecast: number; scenario: number; beds_base: number; beds: number; capacity: number; diverted: number };

export function simulate(forecast: { d: string; forecast: number }[], base: Base, lv: Levers) {
  const mult = 1 + (lv.flu - 1) * base.flu_share * 0.6 + lv.elective * base.elective_share + (lv.heatwave ? 0.08 * base.heat_share : 0);
  const losRatio = Math.max(0.3, (base.los + lv.losDelta) / Math.max(0.5, base.los));
  const capacity = base.capacity * lv.staffing + lv.overflow;
  const days: Day[] = [];
  const win: number[] = [];
  const winBase: number[] = [];
  forecast.forEach((f, i) => {
    const sc = f.forecast * mult;
    win.push(sc); winBase.push(f.forecast);
    if (win.length > 7) { win.shift(); winBase.shift(); }
    const avg = win.reduce((s, x) => s + x, 0) / win.length;
    const avgB = winBase.reduce((s, x) => s + x, 0) / winBase.length;
    // Glide from today's occupancy to the forecast-driven level over the first week.
    const w = Math.min(1, (i + 1) / 7);
    const beds = base.occupied * ((1 - w) + w * (avg / Math.max(1, base.recent_daily)) * losRatio);
    const bedsBase = base.occupied * ((1 - w) + w * (avgB / Math.max(1, base.recent_daily)));
    const over = Math.max(0, beds - capacity);
    days.push({ d: f.d, forecast: f.forecast, scenario: sc, beds_base: bedsBase, beds, capacity, diverted: over / Math.max(0.5, base.los + lv.losDelta) });
  });
  const n = Math.max(1, days.length);
  const adm = days.reduce((s, x) => s + x.scenario, 0);
  const admBase = days.reduce((s, x) => s + x.forecast, 0);
  const diverted = days.reduce((s, x) => s + x.diverted, 0);
  const served = adm - diverted;
  const peak = Math.max(...days.map((x) => x.beds / x.capacity), 0);
  const firstBreach = days.find((x) => x.beds / x.capacity >= 0.95)?.d ?? null;
  const daysOver = days.filter((x) => x.beds / x.capacity >= 0.95).length;
  // Overflow beds and extra staffing cost money; faster discharge assumed cost-neutral.
  const extraCost = lv.overflow * 6500 * n + Math.max(0, lv.staffing - 1) * base.nurses * 4200 * n;
  return {
    days,
    admissions: adm,
    admissionsBase: admBase,
    diverted,
    revenue: served * base.rev_per_case,
    revenueBase: admBase * base.rev_per_case,
    margin: served * base.rev_per_case * base.margin_pct - extraCost,
    marginBase: admBase * base.rev_per_case * base.margin_pct,
    peakOccupancy: peak,
    avgOccupancy: days.reduce((s, x) => s + x.beds / x.capacity, 0) / n,
    firstBreach,
    daysOver,
    capacity,
  };
}
