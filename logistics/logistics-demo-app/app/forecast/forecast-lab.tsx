'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Loading, Page, Panel, Select, money, num, pct, regionOptions, segmentOptions, shortDate, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { BASE_LEVERS, type Capacity, type Econ, type Levers, PRESETS, simulate } from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { BrainCircuit, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Fc = {
  region: string;
  segment: string | null;
  history: { d: string; parcels: number }[];
  forecast: { d: string; parcels: number; lo: number; hi: number; holiday: string | null; weather: number | null }[];
  capacity: Capacity;
  accuracy: { wape: number; days: number } | null;
  importance: { feature_name: string; score: number }[];
  econ: Econ | null;
};

const FEATURE_LABEL: Record<string, string> = {
  IS_WEEKEND: 'Weekend',
  IS_PEAK: 'Peak day',
  IS_CLOSURE: 'Closure holiday',
  IS_SUMMER: 'Summer slowdown',
  ON_CAMPAIGN: 'Shipper campaign',
  WEATHER_SEVERITY: 'Weather severity',
  DIESEL_EUR_L: 'Diesel price',
  aggregated_endogenous_trend_features: 'Trend',
  aggregated_endogenous_cyclic_features: 'Seasonality',
  aggregated_endogenous_lag_features: 'Recent volume',
  aggregated_endogenous_seasonal_features: 'Seasonality',
};

function Lever({ label, value, min, max, step, onChange, format, hint }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string; hint: string }) {
  const id = `lever-${label.replace(/\W/g, '')}`;
  const pos = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium">{t(label)}</label>
        <span className={cn('font-display text-sm font-semibold tabular', value !== 0 && 'text-primary')}>{format(value)}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 w-full accent-[var(--primary)]" style={{ background: `linear-gradient(to right, var(--primary) ${pos}%, var(--secondary) ${pos}%)` }} />
      <p className="mt-1 text-[11px] text-muted-foreground">{t(hint)}</p>
    </div>
  );
}

function Outcome({ label, value, base, fmt, inverse }: { label: string; value: number; base: number; fmt: (n: number) => string; inverse?: boolean }) {
  const d = base ? value / base - 1 : null;
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{label}</p>
      <p className="font-display text-2xl font-semibold tabular">{fmt(value)}</p>
      <p className="text-xs text-panel-foreground/60">{t('baseline')} {fmt(base)} {d != null && Math.abs(d) > 0.0005 && <Delta value={d} inverse={inverse} />}</p>
    </div>
  );
}

const sPct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

export function ForecastLab() {
  const [region, setRegion] = useUrlParam('region', 'DACH');
  const [segment, setSegment] = useUrlParam('segment', 'ALL');
  const { data, error, isPending } = useApi<Fc>(`/api/forecast?region=${encodeURIComponent(region)}&segment=${encodeURIComponent(segment)}`);
  const [lv, setLv] = useState<Levers>(BASE_LEVERS);
  const [preset, setPreset] = useState<string | null>(null);
  const set = (k: keyof Levers) => (v: number) => { setPreset(null); setLv((l) => ({ ...l, [k]: v })); };

  const sim = useMemo(() => (data?.econ && data.forecast.length ? simulate(data.forecast, data.econ, data.capacity, lv) : null), [data, lv]);
  const chart = useMemo(() => {
    if (!data || !sim) return [];
    const hist = data.history.slice(-45).map((h) => ({ d: h.d, actual: h.parcels }));
    const fut = sim.days.map((d) => ({ d: d.d, forecast: Math.round(d.base), scenario: Math.round(d.demand), band: [Math.round(d.lo), Math.round(d.hi)] as [number, number], capacity: Math.round(d.capacity), backlog: Math.round(d.backlog) }));
    return [...hist, ...fut];
  }, [data, sim]);
  const imp = (data?.importance ?? []).map((i) => ({ name: t(FEATURE_LABEL[i.feature_name] ?? i.feature_name), score: +(i.score * 100).toFixed(1) }));

  return (
    <Page>
      <Hero
        eyebrow={t('Forecast Lab · Snowflake ML')}
        title={t('What if the peak hits harder?')}
        lede={
          data?.accuracy
            ? t('Multi-series SNOWFLAKE.ML.FORECAST by region × segment with peak, holiday, campaign, weather and diesel features. Backtest WAPE {w}% over the last {d} days.', { w: data.accuracy.wape, d: data.accuracy.days })
            : t('Multi-series SNOWFLAKE.ML.FORECAST by region × segment with peak, holiday, campaign, weather and diesel features.')
        }
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions(false)} />
            <Select label={t('Segment')} value={segment} onChange={setSegment} options={segmentOptions()} />
          </>
        }
      />
      {error ? (
        <Failed error={error} />
      ) : isPending || !data || !sim ? (
        <Loading h={600} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
            <Panel title={t('Levers')} action={<Button size="sm" variant="ghost" onClick={() => { setLv(BASE_LEVERS); setPreset(null); }}><RotateCcw className="h-3.5 w-3.5" /> {t('Reset')}</Button>}>
              <div className="mb-5 flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button key={p.id} onClick={() => { setPreset(p.id); setLv({ ...BASE_LEVERS, horizon: lv.horizon, ...p.levers }); }}
                    className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', preset === p.id ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-secondary')}>
                    {t(p.label)}
                  </button>
                ))}
              </div>
              <div className="space-y-5">
                <Lever label="Volume surge" value={lv.surge} min={-0.3} max={0.6} step={0.05} onChange={set('surge')} format={sPct} hint="Shipper wins, Black Friday overshoot, lost customer" />
                <Lever label="Diesel price" value={lv.diesel} min={-0.2} max={0.5} step={0.05} onChange={set('diesel')} format={sPct} hint="Fuel is ~32% of linehaul cost" />
                <Lever label="Driver shortage" value={lv.driverShortage} min={0} max={0.3} step={0.01} onChange={set('driverShortage')} format={(v) => `${Math.round(v * 100)}%`} hint="Sick leave, strikes, EU driving-time limits" />
                <Lever label="Weather severity" value={lv.weather} min={0} max={1} step={0.05} onChange={set('weather')} format={(v) => `${Math.round(v * 100)}`} hint="Snow and storms — hits Alpine and Pyrenees lanes hardest" />
                <Lever label="Express upgrade" value={lv.slaTight} min={0} max={0.6} step={0.05} onChange={set('slaTight')} format={(v) => `${Math.round(v * 100)}%`} hint="Share of Standard volume moved to next-day" />
                <Lever label="Alpine pass closure" value={lv.alpineClosure} min={0} max={1} step={1} onChange={set('alpineClosure')} format={(v) => (v ? t('Closed') : t('Open'))} hint="Brenner / Fréjus closed: re-route, longer km, lost capacity" />
                <Lever label="Horizon" value={lv.horizon} min={14} max={90} step={1} onChange={set('horizon')} format={(v) => `${v} ${t('d')}`} hint="Days simulated from tomorrow" />
              </div>
            </Panel>

            <div className="space-y-6">
              <section className="rise relative overflow-hidden rounded-2xl bg-panel p-6 text-panel-foreground">
                <div className="bg-dotgrid absolute inset-0 opacity-30" aria-hidden />
                <div className="relative">
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-signal"><BrainCircuit className="h-4 w-4" /> {t('Scenario outcome · {r}', { r: t(region) })}{segment !== 'ALL' && ` · ${t(segment)}`}</p>
                  <div className="mt-4 grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-6">
                    <Outcome label={t('Parcels demanded')} value={sim.scenario.demand} base={sim.baseline.demand} fmt={(n) => num(n)} />
                    <Outcome label={t('Revenue')} value={sim.scenario.revenue} base={sim.baseline.revenue} fmt={(n) => money(n)} />
                    <Outcome label={t('Margin')} value={sim.scenario.margin} base={sim.baseline.margin} fmt={(n) => money(n)} />
                    <Outcome label={t('On-time')} value={sim.scenario.otp} base={sim.baseline.otp} fmt={(n) => pct(n)} />
                    <Outcome label={t('Backlog at end')} value={sim.scenario.backlogEnd} base={sim.baseline.backlogEnd} fmt={(n) => num(n)} inverse />
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{t('Extra trucks / day')}</p>
                      <p className="font-display text-2xl font-semibold tabular">{sim.scenario.extraTrucks}</p>
                      <p className="text-xs text-panel-foreground/60">
                        {sim.scenario.overflowDay ? <span className="text-risk">{t('Hubs overflow on day {d}', { d: sim.scenario.overflowDay })}</span> : t('No overflow in horizon')}
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              <Panel title={t('Actual, ML forecast and scenario')} subtitle={t('Shaded band = 95% prediction interval · dashed = sort capacity for this slice · red = backlog')}>
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} axisLine={false} tickLine={false} minTickGap={36} />
                      <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={52} />
                      <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                      <Area dataKey="band" name={t('95% interval')} fill="var(--chart-1)" fillOpacity={0.12} stroke="none" />
                      <Bar dataKey="backlog" name={t('Backlog')} fill="var(--risk)" fillOpacity={0.55} barSize={4} />
                      <Line type="monotone" dataKey="actual" name={t('Actual')} stroke="var(--chart-5)" strokeWidth={1.5} dot={false} />
                      <Line type="monotone" dataKey="forecast" name={t('ML forecast')} stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="scenario" name={t('Scenario')} stroke="var(--chart-4)" strokeWidth={2} dot={false} />
                      <Line type="stepAfter" dataKey="capacity" name={t('Capacity')} stroke="var(--chart-2)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel title={t('What drives the forecast')} subtitle={t('Feature importance from the trained model (!EXPLAIN_FEATURE_IMPORTANCE)')}>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={imp} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                      <XAxis type="number" tick={CHART_THEME.tick} axisLine={false} tickLine={false} unit="%" />
                      <YAxis type="category" dataKey="name" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={120} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="score" name={t('Importance %')} fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
