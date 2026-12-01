/**
 * Metric tree definition (Mixpanel-style): which metrics roll up into which, how each one is computed from the
 * additive daily sums returned by /api/tree, and how it is formatted. Every metric is a ratio of window sums,
 * so it gives the same answer for one day, a 7-day rolling point or a 90-day window.
 */

export type Sums = {
  revenue: number; iap: number; ad: number; dau: number; payers: number; installs: number; days: number;
  coh: number; d1: number; coh7: number; d7: number; tut: number; fp7: number; e_dau: number; e_mau: number;
};
export const SUM_KEYS: (keyof Sums)[] = ['revenue', 'iap', 'ad', 'dau', 'payers', 'installs', 'days', 'coh', 'd1', 'coh7', 'd7', 'tut', 'fp7', 'e_dau', 'e_mau'];

export type Fmt = 'money' | 'money2' | 'num' | 'pct' | 'pct2';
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
    formula: 'DAU × ARPDAU  (= IAP + ad revenue)', description: 'All in-app purchase and ad revenue in the period.', source: 'DAILY_KPIS.TOTAL_REVENUE_USD',
    ask: 'What drove total revenue in the last 30 days by title and platform, and how does it compare to the previous 30 days?' },
  { id: 'dau', label: 'Daily Active Users', parent: 'revenue', level: 2, fmt: 'num', value: (s) => div(s.dau, s.days),
    formula: 'average of daily distinct players', description: 'How many players open a game on an average day.', source: 'DAILY_KPIS.DAU',
    ask: 'How did average DAU change by title over the last 90 days?' },
  { id: 'arpdau', label: 'ARPDAU', parent: 'revenue', level: 2, fmt: 'money2', value: (s) => div(s.revenue, s.dau),
    formula: 'revenue ÷ DAU-days', description: 'Average revenue per daily active user — monetization depth.', source: 'DAILY_KPIS',
    ask: 'What was ARPDAU by title and platform in the last 30 days?' },
  { id: 'payer_rate', label: 'Payer Rate', parent: 'revenue', level: 2, fmt: 'pct2', value: (s) => div(s.payers, s.dau),
    formula: 'paying players ÷ DAU-days', description: 'Share of active players who made a purchase that day.', source: 'DAILY_KPIS.PAYERS',
    ask: 'Which titles and countries have the highest payer rate in the last 30 days?' },
  { id: 'installs', label: 'New Installs', parent: 'dau', level: 3, fmt: 'num', value: (s) => s.installs,
    formula: 'paid + organic installs', description: 'New players entering the games — feeds future DAU.', source: 'DAILY_KPIS.INSTALLS',
    ask: 'How many installs did each UA network drive in the last 30 days and at what CPI?' },
  { id: 'd1', label: 'D1 Retention', parent: 'dau', level: 3, fmt: 'pct', value: (s) => div(s.d1, s.coh), lag: 1,
    formula: 'installers active on day 1 ÷ installers', description: 'First-day return rate of new players (by install date).', source: 'PLAYER_SUMMARY.RET_D1',
    ask: 'Show D1 retention by title for the last 8 cohort weeks' },
  { id: 'd7', label: 'D7 Retention', parent: 'dau', level: 3, fmt: 'pct', value: (s) => div(s.d7, s.coh7), lag: 8,
    formula: 'installers active on day 7 ÷ installers (cohorts ≥ 7 days old)', description: 'One-week return rate — the best early signal of long-term DAU.', source: 'PLAYER_SUMMARY.RET_D7',
    ask: 'Show D7 retention by title and UA network for recent cohorts' },
  { id: 'stickiness', label: 'Stickiness', parent: 'dau', level: 3, fmt: 'pct', value: (s) => div(s.e_dau, s.e_mau),
    formula: 'DAU ÷ MAU', description: 'How often monthly players come back each day (title filter only; platform not split).', source: 'V_ENGAGEMENT',
    ask: 'What is stickiness (DAU/MAU) by title?' },
  { id: 'arppu', label: 'IAP ARPPU', parent: 'arpdau', level: 3, fmt: 'money2', value: (s) => div(s.iap, s.payers),
    formula: 'IAP revenue ÷ payer-days', description: 'Average IAP spend of a paying player on a paying day.', source: 'DAILY_KPIS.IAP_REVENUE_USD',
    ask: 'What is IAP revenue per paying user by title and country?' },
  { id: 'ad_per_dau', label: 'Ad Revenue / DAU', parent: 'arpdau', level: 3, fmt: 'money2', value: (s) => div(s.ad, s.dau),
    formula: 'ad revenue ÷ DAU-days', description: 'Ad monetization per active player.', source: 'DAILY_KPIS.AD_REVENUE_USD',
    ask: 'How much ad revenue per DAU does each title make, and how did the interstitial ad A/B test affect it?' },
  { id: 'tutorial', label: 'Tutorial Completion', parent: 'payer_rate', level: 3, fmt: 'pct', value: (s) => div(s.tut, s.coh), lag: 1,
    formula: 'installers who finished the tutorial ÷ installers', description: 'Onboarding quality — the top of the monetization funnel.', source: 'PLAYER_SUMMARY.TUTORIAL_COMPLETE',
    ask: 'What is the tutorial completion rate by title and UA source, and what did the Short Tutorial A/B test show?' },
  { id: 'fp7', label: 'D7 Purchase Conversion', parent: 'payer_rate', level: 3, fmt: 'pct2', value: (s) => div(s.fp7, s.coh7), lag: 8,
    formula: 'installers with a purchase by day 7 ÷ installers', description: 'How fast new players become payers.', source: 'PLAYER_SUMMARY.FIRST_PURCHASE_DAY_N',
    ask: 'What share of new players purchase within 7 days, by title, and what did the Starter Pack Price test change?' },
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
