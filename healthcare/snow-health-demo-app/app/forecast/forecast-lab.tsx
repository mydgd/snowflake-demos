'use client';

import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Loading, Page, Panel, Select, money, num, pct, shortDate, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { CITY_LIST, LINE_LIST } from '@/lib/lists';
import { tr as t } from '@/lib/i18n';
import { DEFAULT_LEVERS, PRESETS, simulate, type Base, type Levers } from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  history: { d: string; actual: number }[];
  forecast: { d: string; forecast: number; lower: number; upper: number }[];
  base: Base | null;
  wape: number | null;
  importance: { feature: string; score: number }[];
};

const TT = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };
const FEATURE_LABEL: Record<string, string> = {
  aggregated_endogenous_trend_features: 'Recent trend',
  aggregated_endogenous_lag_features: 'Recent trend',
  day_of_week: 'Day of week',
  day_of_year: 'Day of year',
  is_weekend: 'Weekend',
  is_holiday: 'Public holiday',
  flu_index: 'Flu season',
  temp_c: 'Temperature',
  in_campaign: 'Campaign',
  month: 'Month',
  week_of_year: 'Week of year',
};

function Slider({ label, value, min, max, step, onChange, fmt, hint }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt: (v: number) => string; hint?: string }) {
  return (
    <label className="block space-y-1">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="font-mono text-xs font-semibold tabular text-primary">{fmt(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </label>
  );
}

export function ForecastLab() {
  const [city, setCity] = useUrlParam('city', 'ALL');
  const [line, setLine] = useUrlParam('line', 'ALL');
  const { data, error } = useApi<Data>(`/api/forecast?city=${encodeURIComponent(city)}&line=${encodeURIComponent(line)}`);
  const [lv, setLv] = useState<Levers>(DEFAULT_LEVERS);
  const [preset, setPreset] = useState<string | null>(null);
  const set = <K extends keyof Levers>(k: K, v: Levers[K]) => { setLv((s) => ({ ...s, [k]: v })); setPreset(null); };

  const sim = useMemo(() => (data?.base ? simulate(data.forecast, data.base, lv) : null), [data, lv]);
  const baseSim = useMemo(() => (data?.base ? simulate(data.forecast, data.base, DEFAULT_LEVERS) : null), [data]);
  const chart = useMemo(() => {
    if (!data || !sim) return [];
    const byD = new Map(sim.days.map((x) => [x.d, x]));
    return [
      ...data.history.map((h) => ({ d: h.d, actual: h.actual })),
      ...data.forecast.map((f) => ({ d: f.d, forecast: f.forecast, band: [f.lower, f.upper], scenario: byD.get(f.d)?.scenario, diverted: byD.get(f.d)?.diverted })),
    ];
  }, [data, sim]);
  const today = data?.forecast[0]?.d;
  const imp = (data?.importance ?? []).reduce<{ feature: string; score: number }[]>((acc, x) => {
    const label = t(FEATURE_LABEL[x.feature.toLowerCase()] ?? x.feature);
    const e = acc.find((a) => a.feature === label);
    if (e) e.score += x.score; else acc.push({ feature: label, score: x.score });
    return acc;
  }, []).slice(0, 7);

  const cityOpts = [{ value: 'ALL', label: t('All hospitals') }, ...CITY_LIST.map((c) => ({ value: c, label: c }))];
  const lineOpts = [{ value: 'ALL', label: t('All service lines') }, ...LINE_LIST.map((l) => ({ value: l, label: t(l) }))];

  return (
    <Page>
      <Hero
        eyebrow={t('Forecast Lab · SNOWFLAKE.ML.FORECAST + what-if simulation')}
        title={t('What happens to our beds if…?')}
        lede={t('90-day ML forecast of admissions per hospital and service line (backtest WAPE {w}). Pull the levers — flu severity, elective backlog, staffing, discharge speed, heatwave, overflow beds — and see occupancy, diverted patients and margin instantly.', { w: data?.wape != null ? pct(data.wape / 100) : '…' })}
        actions={
          <>
            <Select label={t('Hospital')} value={city} onChange={setCity} options={cityOpts} />
            <Select label={t('Service line')} value={line} onChange={setLine} options={lineOpts} />
          </>
        }
      />
      {error && <Failed error={error} />}

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <Panel title={t('Levers')} subtitle={t('Presets or drag the sliders')} delay={40}
          action={<Button size="sm" variant="ghost" onClick={() => { setLv(DEFAULT_LEVERS); setPreset(null); }}><RotateCcw className="mr-1 h-3.5 w-3.5" />{t('Reset')}</Button>}>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => { setLv({ ...DEFAULT_LEVERS, ...p.levers }); setPreset(p.id); }}
                className={cn('rounded-full border px-2.5 py-1 text-xs font-medium transition-colors', preset === p.id ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-secondary')}>
                {t(p.label)}
              </button>
            ))}
          </div>
          <div className="space-y-4">
            <Slider label={t('Flu severity')} value={lv.flu} min={0.5} max={2} step={0.05} onChange={(v) => set('flu', v)} fmt={(v) => `×${v.toFixed(2)}`} hint={t('Scales flu-driven demand in Medical and Acute lines')} />
            <Slider label={t('Elective backlog released')} value={lv.elective} min={0} max={0.4} step={0.01} onChange={(v) => set('elective', v)} fmt={(v) => pct(v, 0, true)} hint={t('Extra surgery and oncology cases')} />
            <Slider label={t('Staffed beds')} value={lv.staffing} min={0.8} max={1.15} step={0.01} onChange={(v) => set('staffing', v)} fmt={(v) => pct(v, 0)} hint={t('Share of beds you can staff with nurses')} />
            <Slider label={t('Length of stay change')} value={lv.losDelta} min={-1.5} max={1} step={0.1} onChange={(v) => set('losDelta', v)} fmt={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} ${t('days')}`} hint={t('Faster discharge frees beds')} />
            <Slider label={t('Overflow beds opened')} value={lv.overflow} min={0} max={150} step={5} onChange={(v) => set('overflow', v)} fmt={(v) => `+${v}`} hint={t('Each costs about ₺6.5K per day')} />
            <label className="flex items-center justify-between text-sm">
              <span className="font-medium">{t('Heatwave')}</span>
              <input type="checkbox" checked={lv.heatwave} onChange={(e) => set('heatwave', e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
            </label>
          </div>
        </Panel>

        <div className="min-w-0 space-y-6">
          <section className="rise relative overflow-hidden rounded-2xl bg-panel p-6 text-panel-foreground">
            <div className="bg-dotgrid absolute inset-0 opacity-50" />
            {!sim || !baseSim ? <Loading h={120} /> : (
              <div className="relative grid grid-cols-2 gap-5 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  [t('Admissions · 90d'), num(sim.admissions), sim.admissions / baseSim.admissions - 1, false],
                  [t('Peak occupancy'), pct(sim.peakOccupancy), sim.peakOccupancy - baseSim.peakOccupancy, true],
                  [t('Days ≥ 95%'), num(sim.daysOver), null, true],
                  [t('Patients diverted'), num(sim.diverted), null, true],
                  [t('Revenue · 90d'), money(sim.revenue), sim.revenue / baseSim.revenue - 1, false],
                  [t('Margin · 90d'), money(sim.margin), sim.margin / baseSim.margin - 1, false],
                ].map(([l, v, d, inv]) => (
                  <div key={String(l)}>
                    <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{l}</p>
                    <p className="font-display text-2xl font-semibold tabular">{v}</p>
                    {d != null && <Delta value={Number(d)} inverse={Boolean(inv)} />}
                  </div>
                ))}
                <p className="col-span-full text-xs text-panel-foreground/70">
                  {sim.firstBreach
                    ? t('Occupancy first crosses 95% on {d} — {n} beds of staffed capacity ({b} at baseline).', { d: shortDate(sim.firstBreach), n: num(Math.round(sim.capacity)), b: num(Math.round(baseSim.capacity)) })
                    : t('Occupancy stays below 95% for the next 90 days with {n} staffed beds.', { n: num(Math.round(sim.capacity)) })}
                </p>
              </div>
            )}
          </section>

          <Panel title={t('Actual, ML forecast and scenario')} subtitle={t('Daily admissions · shaded = forecast interval · red bars = patients diverted when beds run out')} delay={80}>
            {data ? (
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chart} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                    <Tooltip contentStyle={TT} labelFormatter={(l) => shortDate(String(l))}
                      formatter={(v, n) => [Array.isArray(v) ? `${num(Number(v[0]))} – ${num(Number(v[1]))}` : num(Number(v)), n === 'actual' ? t('Actual') : n === 'forecast' ? t('ML forecast') : n === 'scenario' ? t('Scenario') : n === 'band' ? t('Interval') : t('Diverted')]} />
                    {today && <ReferenceLine x={today} stroke="var(--muted-foreground)" strokeDasharray="3 3" label={{ value: t('today'), fill: 'var(--muted-foreground)', fontSize: 11, position: 'insideTopLeft' }} />}
                    <Area dataKey="band" fill="var(--chart-1)" fillOpacity={0.15} stroke="none" />
                    <Line dataKey="actual" stroke="var(--foreground)" strokeWidth={1.5} dot={false} />
                    <Line dataKey="forecast" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                    <Line dataKey="scenario" stroke="var(--signal)" strokeWidth={2} strokeDasharray="5 3" dot={false} />
                    <Bar dataKey="diverted" fill="var(--risk)" />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : <Loading h={320} />}
          </Panel>

          <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <Panel title={t('Bed runway')} subtitle={t('Projected occupied beds vs staffed capacity · scenario vs baseline')} delay={120}>
              {sim && baseSim ? (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={sim.days.map((x, i) => ({ ...x, cap_base: baseSim.days[i]?.capacity }))} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                      <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} domain={['auto', 'auto']} />
                      <Tooltip contentStyle={TT} labelFormatter={(l) => shortDate(String(l))}
                        formatter={(v, n) => [num(Math.round(Number(v))), n === 'beds' ? t('Scenario beds') : n === 'beds_base' ? t('Baseline beds') : n === 'capacity' ? t('Staffed capacity') : t('Baseline capacity')]} />
                      <Area dataKey="beds" fill="var(--signal)" fillOpacity={0.15} stroke="var(--signal)" strokeWidth={2} />
                      <Line dataKey="beds_base" stroke="var(--chart-1)" strokeWidth={1.5} dot={false} />
                      <Line dataKey="capacity" stroke="var(--risk)" strokeWidth={2} strokeDasharray="5 3" dot={false} />
                      <Line dataKey="cap_base" stroke="var(--muted-foreground)" strokeWidth={1} strokeDasharray="2 3" dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : <Loading h={256} />}
            </Panel>
            <Panel title={t('What drives the forecast')} subtitle={t('Feature importance from the ML model')} delay={160}>
              {imp.length ? (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={imp} layout="vertical" margin={{ top: 0, right: 12, left: 8, bottom: 0 }}>
                      <XAxis type="number" hide />
                      <YAxis type="category" dataKey="feature" tick={CHART_THEME.tick} width={110} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={TT} formatter={(v) => [Number(v).toFixed(3), t('Importance')]} />
                      <Bar dataKey="score" fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <Loading h={256} />}
            </Panel>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t('Forecast from DEMO.HEALTHCARE.FORECAST_RESULTS (model HC_ADMISSIONS_MODEL); capacity from V_BED_STATUS. The simulation runs in the browser on top of the forecast.')}</p>
    </Page>
  );
}
