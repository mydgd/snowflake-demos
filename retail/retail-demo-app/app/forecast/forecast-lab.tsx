'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Loading, Page, Panel, Segmented, Select, categoryOptions, money, num, pct, regionOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { BASE_LEVERS, type Econ, type Levers, PRESETS, type Stock, simulate } from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { BrainCircuit, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Fc = {
  region: string;
  category: string;
  history: { d: string; units: number }[];
  forecast: { d: string; units: number; lo: number; hi: number; holiday: string | null }[];
  econ: Econ;
  stock: Stock & { avg_daily: number };
  accuracy: { wape: number; days: number };
  importance: { feature_name: string; score: number }[];
};

const FEATURE_LABEL: Record<string, string> = {
  PROMO_DISCOUNT: 'Promo discount',
  IS_HOLIDAY: 'Holiday',
  IS_WEEKEND: 'Weekend',
  TEMP_C: 'Temperature',
  aggregated_endogenous_trend_features: 'Trend',
  aggregated_endogenous_cyclic_features: 'Seasonality',
  aggregated_endogenous_lag_features: 'Recent demand',
  aggregated_endogenous_seasonal_features: 'Seasonality',
};

function Lever({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
  hint: string;
}) {
  const id = `lever-${label.replace(/\W/g, '')}`;
  const pos = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium">{t(label)}</label>
        <span className={cn('font-display text-sm font-semibold tabular', value !== 0 && 'text-primary')}>{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 w-full accent-[var(--primary)]"
        style={{ background: `linear-gradient(to right, var(--primary) ${pos}%, var(--secondary) ${pos}%)` }}
      />
      <p className="mt-1 text-[11px] text-muted-foreground">{t(hint)}</p>
    </div>
  );
}

function Outcome({ label, value, base, fmt, inverse }: { label: string; value: number; base: number; fmt: (n: number) => string; inverse?: boolean }) {
  const d = base ? value / base - 1 : null;
  return (
    <div className="min-w-0 rounded-lg bg-white/[0.04] p-3">
      <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{t(label)}</p>
      <p className="mt-1 truncate font-display text-2xl font-semibold tabular">{fmt(value)}</p>
      <p className="mt-0.5 text-xs text-panel-foreground/55">
        {Math.abs(value - base) < 1e-6 ? t('same as baseline') : <><Delta value={d} inverse={inverse} /> {t('vs')} {fmt(base)}</>}
      </p>
    </div>
  );
}

export function ForecastLab() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [category, setCategory] = useUrlParam('category', 'Electronics');
  const { data, error, isPending } = useApi<Fc>(`/api/forecast?region=${encodeURIComponent(region)}&category=${encodeURIComponent(category)}`);
  const [lv, setLv] = useState<Levers>(BASE_LEVERS);
  const [preset, setPreset] = useState('base');
  const set = (k: keyof Levers) => (v: number) => {
    setPreset('custom');
    setLv((p) => ({ ...p, [k]: v }));
  };

  const sim = useMemo(() => (data ? simulate(data.forecast, data.econ, data.stock, lv) : null), [data, lv]);

  const chart = useMemo(() => {
    if (!data || !sim) return [];
    const hist = data.history.slice(-45).map((h) => ({ d: h.d, actual: h.units }));
    const fut = sim.days.map((x) => ({ d: x.d, base: x.base, band: [x.lo, x.hi] as [number, number], scenario: x.demand, lost: x.lost > 0.5 ? x.lost : null, inv: x.inv, baseInv: x.baseInv }));
    return [...hist, ...fut];
  }, [data, sim]);

  const s = sim?.scenario;
  const b = sim?.baseline;
  const today = data?.forecast[0]?.d;
  const headline = s && b
    ? s.revenue >= b.revenue
      ? t('This plan adds {v} revenue', { v: money(s.revenue - b.revenue) }) +
        (s.lostRevenue > b.lostRevenue + 1 ? t(' but leaves {v} on the table in stock-outs', { v: money(s.lostRevenue) }) : '')
      : t('This plan costs {v} revenue vs the baseline', { v: money(b.revenue - s.revenue) })
    : null;

  return (
    <Page>
      <Hero
        eyebrow={t('Forecast lab · Snowflake ML FORECAST')}
        title={t('What happens to {cat} demand{reg} if…', { cat: t(category), reg: region !== 'ALL' ? t(' in the {r}', { r: t(region) }) : '' })}
        lede={t("Start from the multi-series ML forecast (trained on holidays, promos, weekends and weather), then pull the levers. Demand, revenue, margin and the inventory runway recompute instantly against today's stock and the supply plan.")}
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
            <Select label={t('Category')} value={category} onChange={setCategory} options={categoryOptions(false)} />
          </>
        }
      />

      {error ? (
        <Failed error={error} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
          <Panel
            title={t('Scenario levers')}
            subtitle={data ? t('Avg price {p} · elasticity {e} · lead time {l}d', { p: money(data.econ.price), e: data.econ.elasticity.toFixed(2), l: Math.round(data.econ.lead_time) }) : t('Loading…')}
            action={
              <Button variant="ghost" size="sm" onClick={() => { setLv(BASE_LEVERS); setPreset('base'); }} aria-label={t('Reset levers')}>
                <RotateCcw className="h-4 w-4" />
              </Button>
            }
            delay={40}
          >
            <div className="mb-5 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  title={t(p.blurb)}
                  onClick={() => { setPreset(p.id); setLv({ ...BASE_LEVERS, horizon: lv.horizon, ...p.levers }); }}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    preset === p.id ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary/60',
                  )}
                >
                  {t(p.label)}
                </button>
              ))}
            </div>
            <div className="space-y-5">
              <Lever label="Shelf price" value={lv.price} min={-0.3} max={0.3} step={0.01} onChange={set('price')} format={(v) => pct(v, 0, true)} hint="Demand responds through the category's price elasticity" />
              <Lever label="Promo discount" value={lv.promoDepth} min={0} max={0.5} step={0.05} onChange={set('promoDepth')} format={(v) => (v ? t('{p} off', { p: (v * 100).toFixed(0) }) : t('none'))} hint="Lift learned from 3 years of promo history" />
              <Lever label="Promo length" value={lv.promoDays} min={3} max={30} step={1} onChange={set('promoDays')} format={(v) => t('{n} days', { n: v })} hint="Promo runs from tomorrow" />
              <Lever label="Marketing spend" value={lv.marketing} min={0} max={0.5} step={0.05} onChange={set('marketing')} format={(v) => pct(v, 0, true)} hint="Diminishing returns above ~25%" />
              <Lever label="Demand shock" value={lv.shock} min={-0.3} max={0.5} step={0.05} onChange={set('shock')} format={(v) => pct(v, 0, true)} hint="Weather, viral trend, competitor closure…" />
              <Lever label="Supplier delay" value={lv.supplierDelay} min={0} max={21} step={1} onChange={set('supplierDelay')} format={(v) => (v ? t('+{n} days', { n: v }) : t('on time'))} hint="Pushes every inbound delivery back" />
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-medium">{t('Horizon')}</span>
                <Segmented label={t('Horizon')} value={lv.horizon} onChange={(v) => setLv((p) => ({ ...p, horizon: v }))} options={[{ value: 30, label: t('30d') }, { value: 60, label: t('60d') }, { value: 90, label: t('90d') }]} />
              </div>
            </div>
          </Panel>

          <div className="min-w-0 space-y-6">
            <section className="rise relative overflow-hidden rounded-2xl bg-panel p-5 text-panel-foreground sm:p-6" style={{ animationDelay: '80ms' }}>
              <div className="bg-dotgrid pointer-events-none absolute inset-0 opacity-40" />
              <div className="relative">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-signal">{t('Scenario outcome · next {n} days', { n: lv.horizon })}</p>
                <p className="mt-2 font-display text-xl font-semibold sm:text-2xl">{headline ?? t('Loading the forecast…')}</p>
                {s && b && (
                  <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <Outcome label="Demand (units)" value={s.demand} base={b.demand} fmt={(n) => num(n)} />
                    <Outcome label="Revenue" value={s.revenue} base={b.revenue} fmt={(n) => money(n)} />
                    <Outcome label="Gross margin" value={s.margin} base={b.margin} fmt={(n) => money(n)} />
                    <Outcome label="Fill rate" value={s.fillRate} base={b.fillRate} fmt={(n) => pct(n, 1)} />
                    <Outcome label="Lost sales" value={s.lostRevenue} base={b.lostRevenue} fmt={(n) => money(n)} inverse />
                  </div>
                )}
                {s && (
                  <p className="mt-4 text-sm text-panel-foreground/70">
                    {s.stockoutDay
                      ? t('⚠ Shelves start running dry on day {d}', { d: s.stockoutDay }) +
                        (b && b.stockoutDay !== s.stockoutDay ? (b.stockoutDay ? t(' (baseline: day {d})', { d: b.stockoutDay }) : t(' (baseline never stocks out)')) : '') +
                        t(' — consider pulling replenishment forward.')
                      : t('Inventory and the current supply plan cover this scenario with no stock-outs.')}
                  </p>
                )}
              </div>
            </section>

            <Panel
              title={t('Demand: actual, ML forecast and your scenario')}
              subtitle={data ? t('Shaded = 95% prediction interval · backtest WAPE {w}% over {d} held-out days', { w: data.accuracy.wape, d: data.accuracy.days }) : t('Loading…')}
              delay={120}
            >
              {isPending || !data ? (
                <Loading h={300} />
              ) : (
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={36} />
                      <YAxis tickFormatter={formatTick} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={48} />
                      <Tooltip content={<ChartTooltip />} />
                      {today && <ReferenceLine x={today} stroke="var(--chart-axis)" strokeDasharray="3 3" label={{ value: t('today'), fill: 'var(--chart-axis)', fontSize: 11, position: 'insideTopRight' }} />}
                      <Area dataKey="band" name={t('Interval')} stroke="none" fill="var(--chart-2)" fillOpacity={0.14} isAnimationActive={false} />
                      <Line dataKey="actual" name={t('Actual')} stroke="var(--foreground)" strokeOpacity={0.7} dot={false} strokeWidth={1.5} isAnimationActive={false} />
                      <Line dataKey="base" name={t('ML forecast')} stroke="var(--chart-2)" dot={false} strokeWidth={2} strokeDasharray="5 4" isAnimationActive={false} />
                      <Line dataKey="scenario" name={t('Scenario')} stroke="var(--chart-1)" dot={false} strokeWidth={2.5} isAnimationActive={false} />
                      <Bar dataKey="lost" name={t('Lost sales')} fill="var(--chart-3)" barSize={4} isAnimationActive={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <Panel title={t('Inventory runway')} subtitle={data ? t('Units on hand · starts at {a} + {b} on order', { a: num(data.stock.on_hand), b: num(data.stock.on_order) }) : t('Loading…')} delay={160}>
                {isPending || !data ? (
                  <Loading h={220} />
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chart.filter((c) => 'inv' in c)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="invRun" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                        <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={36} />
                        <YAxis tickFormatter={formatTick} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={48} />
                        <Tooltip content={<ChartTooltip />} />
                        <ReferenceLine y={data.stock.safety} stroke="var(--chart-4)" strokeDasharray="4 4" label={{ value: t('safety stock'), fill: 'var(--chart-4)', fontSize: 10, position: 'insideBottomRight' }} />
                        <Line dataKey="baseInv" name={t('Baseline stock')} stroke="var(--chart-axis)" dot={false} strokeDasharray="4 4" isAnimationActive={false} />
                        <Area dataKey="inv" name={t('Scenario stock')} stroke="var(--chart-1)" fill="url(#invRun)" strokeWidth={2} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Panel>
              <Panel title={t('What drives this forecast')} subtitle={t('Feature importance from the trained model')} delay={200} action={<BrainCircuit className="h-4 w-4 text-primary" />}>
                {isPending || !data ? (
                  <Loading h={220} />
                ) : (
                  <ul className="space-y-3">
                    {data.importance.map((f) => {
                      const max = data.importance[0]?.score || 1;
                      return (
                        <li key={f.feature_name}>
                          <div className="flex justify-between text-sm">
                            <span>{t(FEATURE_LABEL[f.feature_name] ?? f.feature_name.replace(/_/g, ' ').toLowerCase())}</span>
                            <span className="tabular text-muted-foreground">{(f.score * 100).toFixed(0)}</span>
                          </div>
                          <div className="mt-1 h-1.5 rounded-full bg-secondary">
                            <div className="h-1.5 rounded-full bg-chart-2" style={{ width: `${(f.score / max) * 100}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
