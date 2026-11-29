/**
 * Forecast Lab what-if engine. Starts from the ML forecast (daily passenger demand) and applies levers:
 *   fare change  → demand × (1 + elasticity × fare%)      (elasticity is the pax-weighted cabin elasticity)
 *   event shock  → demand × (1 + shock%)
 *   capacity     → seats  × (1 + capacity%)               (upgauge / extra frequencies)
 *   crew short   → seats  × (1 − crew%)                   (flights that cannot be crewed)
 *   sandstorm    → N disrupted days from day 7: seats × 0.55, demand × 0.9
 *   fuel price   → cost per seat × (1 + fuelShare × fuel%)
 * Passengers carried = min(demand, seats); the rest is spilled.
 */
export type Levers = { fare: number; shock: number; capacity: number; crew: number; storm: number; fuel: number };
export type Base = { seats_per_day: number; avg_fare: number; cost_per_seat: number; fuel_share: number; elasticity: number };
export type FcPoint = { d: string; fc: number; lo: number; hi: number; event_name?: string | null };

export const ZERO: Levers = { fare: 0, shock: 0, capacity: 0, crew: 0, storm: 0, fuel: 0 };

export const PRESETS: { id: string; label: string; levers: Levers }[] = [
  { id: 'base', label: 'Baseline', levers: ZERO },
  { id: 'event', label: 'Mega event in Dubai (+25% demand)', levers: { ...ZERO, shock: 0.25 } },
  { id: 'upgauge', label: 'Upgauge to A380 (+20% seats)', levers: { ...ZERO, capacity: 0.2, shock: 0.05 } },
  { id: 'sale', label: 'Fare sale −15%', levers: { ...ZERO, fare: -0.15 } },
  { id: 'storm', label: 'Shamal sandstorm (4 days)', levers: { ...ZERO, storm: 4 } },
  { id: 'fuel', label: 'Jet fuel spike +35%', levers: { ...ZERO, fuel: 0.35 } },
  { id: 'crew', label: 'Crew shortage −8% flying', levers: { ...ZERO, crew: 0.08 } },
];

export type SimDay = { d: string; baseline: number; scenario: number; lo: number; hi: number; seats: number; baseSeats: number; carried: number; spill: number; event_name?: string | null };
export type SimTotals = { demand: number; carried: number; seats: number; spill: number; revenue: number; cost: number; profit: number; lf: number };

function run(fc: FcPoint[], base: Base, l: Levers, horizon: number) {
  const days: SimDay[] = [];
  const tot: SimTotals = { demand: 0, carried: 0, seats: 0, spill: 0, revenue: 0, cost: 0, profit: 0, lf: 0 };
  const fareMult = 1 + l.fare;
  const demandMult = Math.max(0, 1 + base.elasticity * l.fare) * (1 + l.shock);
  const seatMult = (1 + l.capacity) * (1 - l.crew);
  const costPerSeat = base.cost_per_seat * (1 + base.fuel_share * l.fuel) * (1 + l.capacity * -0.05); // bigger gauge = slightly lower unit cost
  fc.slice(0, horizon).forEach((p, i) => {
    const storm = i >= 7 && i < 7 + l.storm;
    const demand = Number(p.fc) * demandMult * (storm ? 0.9 : 1);
    const seats = base.seats_per_day * seatMult * (storm ? 0.55 : 1);
    const carried = Math.min(demand, seats);
    const spill = Math.max(0, demand - seats);
    const revenue = carried * base.avg_fare * fareMult;
    const cost = seats * costPerSeat;
    tot.demand += demand; tot.carried += carried; tot.seats += seats; tot.spill += spill; tot.revenue += revenue; tot.cost += cost;
    days.push({ d: p.d, baseline: Number(p.fc), scenario: demand, lo: Number(p.lo), hi: Number(p.hi), seats, baseSeats: base.seats_per_day, carried, spill, event_name: p.event_name });
  });
  tot.profit = tot.revenue - tot.cost;
  tot.lf = tot.seats ? tot.carried / tot.seats : 0;
  return { days, tot };
}

export function simulate(fc: FcPoint[], base: Base, levers: Levers, horizon = 90) {
  const baseline = run(fc, base, ZERO, horizon);
  const scenario = run(fc, base, levers, horizon);
  return { days: scenario.days, baseline: baseline.tot, scenario: scenario.tot };
}
