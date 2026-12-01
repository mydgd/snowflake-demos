/**
 * What-if engine for the Forecast Lab. Pure functions, no I/O.
 * Baseline = ML forecast of DAU and revenue. Levers change it:
 *  - UA spend and CPI change paid installs/day; each extra install cohort decays along the observed retention curve
 *    and monetizes at the baseline ARPDAU (so extra spend shows up as DAU and revenue over time, not instantly).
 *  - Offer discount lowers the price but lifts payer conversion (elasticity 1.8) on IAP revenue.
 *  - A live-ops event lifts DAU and IAP in its first 14 days.
 *  - Ad frequency lifts ad revenue but costs retention (calibrated on the Interstitial Ad Frequency A/B test).
 *  - A server outage on day 5 wipes that share of the day's revenue and churns a slice of players for good.
 */

export type Levers = {
  uaSpendPct: number; // -50 .. +100
  cpiPct: number; // -30 .. +50
  discountPct: number; // 0 .. 50
  adFreqPct: number; // -50 .. +100
  outageHours: number; // 0 .. 12
  liveEvent: boolean;
};

export const BASE_LEVERS: Levers = { uaSpendPct: 0, cpiPct: 0, discountPct: 0, adFreqPct: 0, outageHours: 0, liveEvent: false };

export const PRESETS: { id: string; label: string; levers: Partial<Levers> }[] = [
  { id: 'holiday', label: 'Holiday season push', levers: { uaSpendPct: 60, liveEvent: true } },
  { id: 'privacy', label: 'iOS privacy CPI shock', levers: { cpiPct: 35 } },
  { id: 'ads', label: 'Aggressive ad monetization', levers: { adFreqPct: 80 } },
  { id: 'sale', label: 'Starter pack sale + event', levers: { discountPct: 40, liveEvent: true } },
  { id: 'outage', label: 'Server outage (6 h)', levers: { outageHours: 6 } },
];

export type Base = {
  paid_installs_day: number;
  ad_share: number;
  arpdau: number;
  spend_day: number;
  cpi: number;
  ltv_d180: number | null;
};
export type DayInput = { d: string; dau: number; revenue: number; dau_lo: number; dau_hi: number; rev_lo: number; rev_hi: number };
export type DayOut = DayInput & { simDau: number; simRevenue: number; uaCost: number; extraInstalls: number };

export function simulate(days: DayInput[], base: Base, curve: { day: number; r: number }[], lv: Levers) {
  const ret = (age: number) => (age <= 0 ? 1 : curve.find((c) => c.day === Math.min(age, 90))?.r ?? curve[curve.length - 1]?.r ?? 0);
  const spendMult = 1 + lv.uaSpendPct / 100;
  const cpiMult = 1 + lv.cpiPct / 100;
  // Paid installs scale with spend / CPI; a small diminishing-returns term for large budget increases.
  const installMult = (spendMult / cpiMult) * (lv.uaSpendPct > 0 ? 1 - Math.min(0.25, lv.uaSpendPct / 400) : 1);
  const extraPerDay = base.paid_installs_day * (installMult - 1);
  const d = lv.discountPct / 100;
  const iapMult = (1 - d) * (1 + 1.8 * d);
  const adF = lv.adFreqPct / 100;
  const adMult = 1 + adF * 0.8;
  const outageChurn = lv.outageHours * 0.004;

  const out: DayOut[] = days.map((x, i) => {
    let extraDau = 0;
    for (let a = 0; a <= i; a++) extraDau += extraPerDay * ret(a);
    const eventOn = lv.liveEvent && i < 14;
    const adRetention = adF > 0 ? 1 - Math.min(1, i / 14) * 0.06 * adF : 1 + Math.min(1, i / 14) * 0.02 * -adF;
    const churn = lv.outageHours > 0 && i >= 5 ? 1 - outageChurn : 1;
    const dau = Math.max(0, (x.dau * adRetention * churn + extraDau) * (eventOn ? 1.08 : 1));
    const scale = x.dau ? dau / x.dau : 1;
    const iap = x.revenue * (1 - base.ad_share) * scale * iapMult * (eventOn ? 1.15 : 1);
    const ad = x.revenue * base.ad_share * scale * adMult;
    let rev = iap + ad;
    if (lv.outageHours > 0 && i === 5) rev *= 1 - lv.outageHours / 24;
    return { ...x, simDau: dau, simRevenue: rev, uaCost: base.spend_day * spendMult, extraInstalls: extraPerDay };
  });

  const sum = (k: keyof DayOut) => out.reduce((s, o) => s + Number(o[k]), 0);
  const baseRevenue = sum('revenue');
  const revenue = sum('simRevenue');
  const baseUa = base.spend_day * days.length;
  const uaCost = sum('uaCost');
  const extraInstalls = extraPerDay * days.length;
  // Value of the extra installs beyond the horizon: predicted D180 LTV minus what the horizon already captured.
  const ltvTail = base.ltv_d180 != null ? Math.max(0, extraInstalls * base.ltv_d180 * 0.35) : 0;
  return {
    days: out,
    baseRevenue,
    revenue,
    avgDau: sum('simDau') / (days.length || 1),
    baseAvgDau: sum('dau') / (days.length || 1),
    uaCost,
    baseUa,
    extraInstalls,
    contribution: revenue - uaCost,
    baseContribution: baseRevenue - baseUa,
    incrementalRoas: uaCost - baseUa > 0 ? (revenue - baseRevenue + ltvTail) / (uaCost - baseUa) : null,
    effectiveCpi: base.cpi * cpiMult,
  };
}
