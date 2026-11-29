'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Loading, Page, Panel, Segmented, Select, cabinOptions, money, num, pct, regionOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { type Base, type FcPoint, type Levers, PRESETS, ZERO, simulate } from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Fc = {
  history: { d: string; demand: number; pax: number; seats: number }[];
  forecast: FcPoint[];
  base: Base & { flights_per_day: number };
  importance: { feature_name: string; score: number }[];
  wape: number | null;
};

const FEATURE: Record<string, string> = {
  IS_TRADE_EVENT: 'Trade shows (GITEX, Airshow)', IS_SUMMER: 'Summer season', PROMO_DISCOUNT: 'Fare promotions', IS_RAMADAN: 'Ramadan',
  IS_PEAK_HOLIDAY: 'Eid / National Day / winter holidays', TEMP_C: 'DXB temperature', IS_WEEKEND: 'Weekend',
};

const LEVERS: { k: keyof Levers; label: string; min: number; max: number; step: number; fmt: (v: number) => string }[] = [
  { k: 'fare', label: 'Fare change', min: -0.3, max: 0.3, step: 0.01, fmt: (v) => pct(v, 0, true) },
  { k: 'shock', label: 'Event demand shock', min: -0.3, max: 0.5, step: 0.01, fmt: (v) => pct(v, 0, true) },
  { k: 'capacity', label: 'Added capacity (upgauge / frequency)', min: -0.2, max: 0.4, step: 0.01, fmt: (v) => pct(v, 0, true) },
  { k: 'crew', label: 'Crew shortage', min: 0, max: 0.2, step: 0.01, fmt: (v) => pct(v, 0) },
  { k: 'storm', label: 'Sandstorm disruption days', min: 0, max: 10, step: 1, fmt: (v) => `${v} ${tr_d()}` },
  { k: 'fuel', label: 'Jet fuel price', min: -0.3, max: 0.6, step: 0.01, fmt: (v) => pct(v, 0, true) },
];
function tr_d() { return t('d'); }

export function ForecastLab() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [cabin, setCabin] = useUrlParam('cabin', 'ALL');
  const [horizon, setHorizon] = useState(90);
  const [lv, setLv] = useState<Levers>(ZERO);
  const [preset, setPreset] = useState('base');
  const q = useApi<Fc>(`/api/forecast?region=${encodeURIComponent(region)}&cabin=${cabin}`);
  const d = q.data;

  const sim = useMemo(() => (d?.base ? simulate(d.forecast, d.base, lv, horizon) : null), [d, lv, horizon]);
  const chart = useMemo(() => {
    if (!d || !sim) return [];
    const hist = d.history.slice(-60).map((h) => ({ d: h.d, actual: h.demand, seatsHist: h.seats }));
    return [...hist, ...sim.days.map((s) => ({ d: s.d, baseline: s.baseline, band: [s.lo, s.hi] as [number, number], scenario: s.scenario, seats: s.seats, spill: s.spill, event_name: s.event_name }))];
  }, [d, sim]);
  const b = sim?.baseline;
  const s = sim?.scenario;
  const dd = (a?: number, c?: number) => (a != null && c ? a / c - 1 : null);
  const changed = JSON.stringify(lv) !== JSON.stringify(ZERO);

  return (
    <Page>
      <Hero
        eyebrow={t('Forecast Lab · Snowflake ML')}
        title={t('What happens to demand, seats and profit if…?')}
        lede={
          <>
            {t('Start from the SNOWFLAKE.ML.FORECAST model (region × cabin, Dubai calendar features) and pull the levers a network planner controls.')}
            {d?.wape != null && <> {t('Backtest WAPE on the last 60 days: {w}.', { w: pct(d.wape) })}</>}
          </>
        }
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
            <Select label={t('Cabin')} value={cabin} onChange={setCabin} options={cabinOptions()} />
            <Segmented label={t('Horizon')} value={horizon} onChange={setHorizon} options={[{ value: 30, label: t('30d') }, { value: 60, label: t('60d') }, { value: 90, label: t('90d') }]} />
          </>
        }
      />
      {q.error && <Failed error={q.error} />}

      <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
        <Panel title={t('Scenario levers')} subtitle={t('Presets or fine-tune each driver')}>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => { setPreset(p.id); setLv(p.levers); }} className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', preset === p.id ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground')}>
                {t(p.label)}
              </button>
            ))}
          </div>
          <div className="space-y-4">
            {LEVERS.map((l) => (
              <label key={l.k} className="block">
                <div className="flex justify-between text-xs"><span>{t(l.label)}</span><span className="font-semibold tabular">{l.fmt(lv[l.k])}</span></div>
                <input type="range" min={l.min} max={l.max} step={l.step} value={lv[l.k]} className="mt-1 w-full accent-[var(--primary)]"
                  onChange={(e) => { setPreset(''); setLv({ ...lv, [l.k]: Number(e.target.value) }); }} />
              </label>
            ))}
          </div>
          {d?.base && (
            <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
              {t('Baseline: {s} seats/day, average fare {f}, cost per seat {c}, fare elasticity {e}.', { s: num(d.base.seats_per_day), f: money(d.base.avg_fare), c: money(d.base.cost_per_seat), e: Number(d.base.elasticity).toFixed(2) })}
            </p>
          )}
        </Panel>

        <div className="min-w-0 space-y-6">
          <section className="rise rounded-2xl bg-panel p-6 text-panel-foreground">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-signal">{changed ? t('Scenario vs ML baseline') : t('ML baseline')} · {t('next {n} days', { n: horizon })}</p>
            {s && b ? (
              <div className="mt-4 grid grid-cols-2 gap-6 md:grid-cols-3 xl:grid-cols-6">
                {[
                  { l: t('Demand'), v: num(s.demand), d: dd(s.demand, b.demand) },
                  { l: t('Passengers carried'), v: num(s.carried), d: dd(s.carried, b.carried) },
                  { l: t('Load factor'), v: pct(s.lf), d: dd(s.lf, b.lf) },
                  { l: t('Revenue'), v: money(s.revenue), d: dd(s.revenue, b.revenue) },
                  { l: t('Operating profit'), v: money(s.profit), d: b.profit ? (s.profit - b.profit) / Math.abs(b.profit) : null },
                  { l: t('Spilled pax'), v: num(s.spill), d: dd(s.spill, b.spill), inv: true },
                ].map((k) => (
                  <div key={k.l}>
                    <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{k.l}</p>
                    <p className="font-display text-2xl font-semibold tabular">{k.v}</p>
                    {changed && <Delta value={k.d} inverse={k.inv} />}
                  </div>
                ))}
              </div>
            ) : <div className="mt-4"><Loading h={70} /></div>}
          </section>

          <Panel title={t('Demand: actual, ML forecast and scenario')} subtitle={t('Shaded = 95% prediction interval; dashed = seats; red bars = spilled passengers')}>
            {d ? (
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chart} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={36} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} width={56} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {chart.filter((c, i, a) => 'event_name' in c && c.event_name && a.findIndex((x) => (x as { event_name?: string }).event_name === c.event_name) === i).map((c) => (
                      <ReferenceLine key={c.d} x={c.d} stroke="var(--chart-4)" strokeDasharray="3 3" label={{ value: t(String((c as { event_name?: string }).event_name)), fill: 'var(--chart-axis)', fontSize: 10, position: 'insideTopLeft' }} />
                    ))}
                    <Area dataKey="band" name={t('95% interval')} stroke="none" fill="var(--chart-1)" fillOpacity={0.14} isAnimationActive={false} />
                    <Bar dataKey="spill" name={t('Spill')} fill="var(--risk)" opacity={0.6} isAnimationActive={false} />
                    <Line dataKey="actual" name={t('Actual demand')} stroke="var(--chart-axis)" dot={false} strokeWidth={1.4} isAnimationActive={false} />
                    <Line dataKey="baseline" name={t('ML forecast')} stroke="var(--chart-1)" dot={false} strokeWidth={2} isAnimationActive={false} />
                    {changed && <Line dataKey="scenario" name={t('Scenario')} stroke="var(--chart-2)" dot={false} strokeWidth={2.2} isAnimationActive={false} />}
                    <Line dataKey="seats" name={t('Seats')} stroke="var(--chart-4)" strokeDasharray="5 4" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                    <Line dataKey="seatsHist" name={t('Seats (history)')} stroke="var(--chart-4)" strokeDasharray="2 4" dot={false} strokeWidth={1} isAnimationActive={false} legendType="none" />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : <Loading h={320} />}
          </Panel>

          <Panel title={t('What drives the forecast')} subtitle={t('Feature importance from the ML.FORECAST model (EXPLAIN_FEATURE_IMPORTANCE)')}>
            {d ? (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.importance.map((i) => ({ ...i, label: t(FEATURE[i.feature_name] ?? i.feature_name) }))} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="label" tick={{ ...CHART_THEME.tick, fontSize: 11 }} width={220} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v) => Number(v).toFixed(3)} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                    <Bar dataKey="score" name={t('Importance')} fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <Loading h={220} />}
          </Panel>
        </div>
      </div>
    </Page>
  );
}
