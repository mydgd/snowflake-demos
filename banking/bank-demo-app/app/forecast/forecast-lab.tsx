'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Loading, Page, Panel, Segmented, Select, categoryOptions, locationOptions, money, num, pct, regionOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import {
  BASE_CASH, BASE_PRODUCT, CASH_PRESETS, PRODUCT_PRESETS,
  type CashEcon, type CashLevers, type CashStock, type Fc, type ProductEcon, type ProductLevers,
  simulateCash, simulateProduct,
} from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { BrainCircuit, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Common = {
  history: { d: string; units: number }[];
  forecast: (Fc[number] & { holiday: string | null; payday: number })[];
  accuracy: { wape: number; days: number };
  importance: { feature_name: string; score: number }[];
};
type AtmData = Common & { mode: 'atm'; region: string; location: string; econ: CashEcon; stock: CashStock & { avg_daily: number } };
type ProdData = Common & { mode: 'product'; category: string; econ: ProductEcon };

const FEATURE_LABEL: Record<string, string> = {
  IS_PAYDAY: 'Payday',
  IS_BAYRAM_EVE: 'Bayram eve',
  IS_BAYRAM: 'Bayram days',
  IS_HOLIDAY: 'Holiday',
  IS_WEEKEND: 'Weekend',
  CAMPAIGN_UPLIFT: 'Campaign',
  POLICY_RATE: 'Policy rate',
  aggregated_endogenous_trend_features: 'Trend',
  aggregated_endogenous_cyclic_features: 'Seasonality',
  aggregated_endogenous_lag_features: 'Recent demand',
  aggregated_endogenous_seasonal_features: 'Seasonality',
};

function Lever({ label, value, min, max, step, onChange, format, hint }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string; hint: string;
}) {
  const id = `lever-${label.replace(/\W/g, '')}`;
  const pos = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium">{t(label)}</label>
        <span className="font-display text-sm font-semibold tabular text-primary">{format(value)}</span>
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
  const d = base ? value / Math.abs(base) - Math.sign(base) : null;
  return (
    <div className="min-w-0 rounded-lg bg-white/[0.04] p-3">
      <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{t(label)}</p>
      <p className="mt-1 truncate font-display text-2xl font-semibold tabular">{fmt(value)}</p>
      <p className="mt-0.5 text-xs text-panel-foreground/55">
        {Math.abs(value - base) < Math.max(1e-6, Math.abs(base) * 1e-4) ? t('same as baseline') : <><Delta value={d} inverse={inverse} /> {t('vs')} {fmt(base)}</>}
      </p>
    </div>
  );
}

function Presets<T>({ presets, active, onPick }: { presets: { id: string; label: string; blurb: string; levers: Partial<T> }[]; active: string; onPick: (p: { id: string; levers: Partial<T> }) => void }) {
  return (
    <div className="mb-5 flex flex-wrap gap-1.5">
      {presets.map((p) => (
        <button
          key={p.id}
          title={t(p.blurb)}
          onClick={() => onPick(p)}
          className={cn(
            'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            active === p.id ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary/60',
          )}
        >
          {t(p.label)}
        </button>
      ))}
    </div>
  );
}

function Drivers({ data }: { data: Common }) {
  const max = data.importance[0]?.score || 1;
  return (
    <ul className="space-y-3">
      {data.importance.map((f) => (
        <li key={f.feature_name}>
          <div className="flex justify-between text-sm">
            <span>{t(FEATURE_LABEL[f.feature_name] ?? f.feature_name.replace(/_/g, ' ').toLowerCase())}</span>
            <span className="tabular text-muted-foreground">{(f.score * 100).toFixed(0)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-secondary">
            <div className="h-1.5 rounded-full bg-chart-2" style={{ width: `${(f.score / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function DemandChart({ chart, today, unit }: { chart: Record<string, unknown>[]; today?: string; unit: 'cash' | 'txn' }) {
  return (
    <div className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
          <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={36} />
          <YAxis tickFormatter={(v) => (unit === 'cash' ? `₺${formatTick(v)}` : formatTick(v))} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={52} />
          <Tooltip content={<ChartTooltip />} />
          {today && <ReferenceLine x={today} stroke="var(--chart-axis)" strokeDasharray="3 3" label={{ value: t('today'), fill: 'var(--chart-axis)', fontSize: 11, position: 'insideTopRight' }} />}
          <Area dataKey="band" name={t('Interval')} stroke="none" fill="var(--chart-2)" fillOpacity={0.14} isAnimationActive={false} />
          <Line dataKey="actual" name={t('Actual')} stroke="var(--foreground)" strokeOpacity={0.7} dot={false} strokeWidth={1.5} isAnimationActive={false} />
          <Line dataKey="base" name={t('ML forecast')} stroke="var(--chart-2)" dot={false} strokeWidth={2} strokeDasharray="5 4" isAnimationActive={false} />
          <Line dataKey="scenario" name={t('Scenario')} stroke="var(--chart-1)" dot={false} strokeWidth={2.5} isAnimationActive={false} />
          {unit === 'cash' && <Bar dataKey="lost" name={t('Declined withdrawals')} fill="var(--chart-3)" barSize={4} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function CashLab({ region, location, setRegion, setLocation, modeSwitch }: { region: string; location: string; setRegion: (v: string) => void; setLocation: (v: string) => void; modeSwitch: React.ReactNode }) {
  const { data, error, isPending } = useApi<AtmData>(`/api/forecast?mode=atm&region=${encodeURIComponent(region)}&location=${encodeURIComponent(location)}`);
  const [lv, setLv] = useState<CashLevers>(BASE_CASH);
  const [preset, setPreset] = useState('base');
  const set = (k: keyof CashLevers) => (v: number) => { setPreset('custom'); setLv((p) => ({ ...p, [k]: v })); };
  const sim = useMemo(() => (data ? simulateCash(data.forecast, data.econ, data.stock, lv) : null), [data, lv]);
  const chart = useMemo(() => {
    if (!data || !sim) return [];
    return [
      ...data.history.slice(-45).map((h) => ({ d: h.d, actual: h.units })),
      ...sim.days.map((x) => ({ d: x.d, base: x.base, band: [x.lo, x.hi] as [number, number], scenario: x.demand, lost: x.lost > 1 ? x.lost : null, inv: x.inv, baseInv: x.baseInv })),
    ];
  }, [data, sim]);
  const s = sim?.scenario;
  const b = sim?.baseline;
  const headline = s && b
    ? s.declined > b.declined + 1
      ? t('This plan turns away {v} of customer withdrawals', { v: money(s.declined) })
      : s.idleCost < b.idleCost - 1
        ? t('This plan frees {v} of idle-cash carrying cost with service at {p}', { v: money(b.idleCost - s.idleCost), p: pct(s.serviceLevel, 1) })
        : t('Cash plan holds: {p} of withdrawals served', { p: pct(s.serviceLevel, 1) })
    : null;

  return (
    <>
      <Hero
        eyebrow={t('Forecast lab · Snowflake ML FORECAST')}
        title={t('What happens to ATM cash{reg} if…', { reg: region !== 'ALL' ? t(' in {r}', { r: t(region) }) : '' })}
        lede={t('Start from the multi-series ML forecast of cash withdrawals (trained on paydays, Bayram eves, holidays and weekends), then pull the levers. Service level, declined withdrawals and idle-cash cost recompute instantly against the cash loaded in the ATMs and the CIT plan.')}
        actions={<>{modeSwitch}<Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} /><Select label={t('Location')} value={location} onChange={setLocation} options={locationOptions()} /></>}
      />
      {error ? <Failed error={error} /> : (
        <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
          <Panel
            title={t('Scenario levers')}
            subtitle={data ? t('{n} ATMs · capacity {c} · CIT lead time {l}d', { n: data.econ.atms, c: money(data.econ.capacity), l: Math.round(data.econ.lead_time) }) : t('Loading…')}
            action={<Button variant="ghost" size="sm" onClick={() => { setLv(BASE_CASH); setPreset('base'); }} aria-label={t('Reset levers')}><RotateCcw className="h-4 w-4" /></Button>}
            delay={40}
          >
            <Presets presets={CASH_PRESETS} active={preset} onPick={(p) => { setPreset(p.id); setLv({ ...BASE_CASH, horizon: lv.horizon, ...p.levers }); }} />
            <div className="space-y-5">
              <Lever label="Cash demand shock" value={lv.shock} min={-0.3} max={0.8} step={0.05} onChange={set('shock')} format={(v) => pct(v, 0, true)} hint="Bayram eve, salary day, festival, bank-run rumour…" />
              <Lever label="Shift to digital payments" value={lv.digital} min={0} max={0.4} step={0.05} onChange={set('digital')} format={(v) => pct(v, 0)} hint="Share of cash moving to card, QR and FAST transfers" />
              <Lever label="CIT delay" value={lv.citDelay} min={0} max={3} step={1} onChange={set('citDelay')} format={(v) => (v ? t('+{n} days', { n: v }) : t('on time'))} hint="Armoured-truck strike, weather, road closures" />
              <Lever label="CIT visit cycle" value={lv.cycle} min={1} max={5} step={1} onChange={set('cycle')} format={(v) => t('every {n} days', { n: v })} hint="Fewer visits cut CIT fees but raise cash-out risk" />
              <Lever label="Load level" value={lv.loadPct} min={0.4} max={1} step={0.05} onChange={set('loadPct')} format={(v) => pct(v, 0)} hint="Share of capacity loaded per visit — more cash = more idle cost" />
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-medium">{t('Horizon')}</span>
                <Segmented label={t('Horizon')} value={lv.horizon} onChange={(v) => setLv((p) => ({ ...p, horizon: v }))} options={[{ value: 14, label: t('14d') }, { value: 30, label: t('30d') }, { value: 60, label: t('60d') }]} />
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
                    <Outcome label="Cash demand" value={s.demand} base={b.demand} fmt={(n) => money(n)} />
                    <Outcome label="Service level" value={s.serviceLevel} base={b.serviceLevel} fmt={(n) => pct(n, 1)} />
                    <Outcome label="Declined" value={s.declined} base={b.declined} fmt={(n) => money(n)} inverse />
                    <Outcome label="Idle-cash cost" value={s.idleCost} base={b.idleCost} fmt={(n) => money(n)} inverse />
                    <Outcome label="CIT visits" value={s.deliveries} base={b.deliveries} fmt={(n) => num(n)} inverse />
                  </div>
                )}
                {s && (
                  <p className="mt-4 text-sm text-panel-foreground/70">
                    {s.cashOutDay
                      ? t('⚠ ATMs start running dry on day {d}', { d: s.cashOutDay }) + (b && b.cashOutDay !== s.cashOutDay ? (b.cashOutDay ? t(' (baseline: day {d})', { d: b.cashOutDay }) : t(' (baseline never runs out)')) : '') + t(' — pull the next CIT run forward.')
                      : t('Loaded cash and the CIT plan cover this scenario with no cash-outs.')}
                  </p>
                )}
              </div>
            </section>
            <Panel title={t('ATM cash demand: actual, ML forecast and your scenario')} subtitle={data ? t('Shaded = 95% prediction interval · backtest WAPE {w}% over {d} held-out days', { w: data.accuracy.wape, d: data.accuracy.days }) : t('Loading…')} delay={120}>
              {isPending || !data ? <Loading h={300} /> : <DemandChart chart={chart} today={data.forecast[0]?.d} unit="cash" />}
            </Panel>
            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <Panel title={t('Cash runway')} subtitle={data ? t('Cash in ATMs · starts at {a} + {b} on order', { a: money(data.stock.on_hand), b: money(data.stock.on_order) }) : t('Loading…')} delay={160}>
                {isPending || !data ? <Loading h={220} /> : (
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
                        <YAxis tickFormatter={(v) => `₺${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={52} />
                        <Tooltip content={<ChartTooltip />} />
                        <ReferenceLine y={data.stock.safety} stroke="var(--chart-4)" strokeDasharray="4 4" label={{ value: t('safety cash'), fill: 'var(--chart-4)', fontSize: 10, position: 'insideBottomRight' }} />
                        <Line dataKey="baseInv" name={t('Baseline cash')} stroke="var(--chart-axis)" dot={false} strokeDasharray="4 4" isAnimationActive={false} />
                        <Area dataKey="inv" name={t('Scenario cash')} stroke="var(--chart-1)" fill="url(#invRun)" strokeWidth={2} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Panel>
              <Panel title={t('What drives this forecast')} subtitle={t('Feature importance from the trained model')} delay={200} action={<BrainCircuit className="h-4 w-4 text-primary" />}>
                {isPending || !data ? <Loading h={220} /> : <Drivers data={data} />}
              </Panel>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ProductLab({ category, setCategory, modeSwitch }: { category: string; setCategory: (v: string) => void; modeSwitch: React.ReactNode }) {
  const { data, error, isPending } = useApi<ProdData>(`/api/forecast?mode=product&category=${encodeURIComponent(category)}`);
  const [lv, setLv] = useState<ProductLevers>(BASE_PRODUCT);
  const [preset, setPreset] = useState('base');
  const set = (k: keyof ProductLevers) => (v: number) => { setPreset('custom'); setLv((p) => ({ ...p, [k]: v })); };
  const sim = useMemo(() => (data ? simulateProduct(data.forecast, data.econ, lv) : null), [data, lv]);
  const chart = useMemo(() => {
    if (!data || !sim) return [];
    return [
      ...data.history.slice(-45).map((h) => ({ d: h.d, actual: h.units })),
      ...sim.days.map((x) => ({ d: x.d, base: x.base, band: [x.lo, x.hi] as [number, number], scenario: x.demand, revenue: x.revenue, baseRevenue: x.baseRevenue })),
    ];
  }, [data, sim]);
  const s = sim?.scenario;
  const b = sim?.baseline;
  const headline = s && b
    ? s.revenue >= b.revenue
      ? t('This scenario adds {v} revenue and {n} new accounts', { v: money(s.revenue - b.revenue), n: num(Math.max(0, s.newAccounts - b.newAccounts)) })
      : t('This scenario costs {v} revenue vs the baseline', { v: money(b.revenue - s.revenue) })
    : null;
  const policy = data?.econ.policy_rate ?? 31;

  return (
    <>
      <Hero
        eyebrow={t('Forecast lab · Snowflake ML FORECAST')}
        title={t('What happens to {cat} demand if…', { cat: t(category) })}
        lede={t('The product-demand model learned from 3 years of transactions, campaigns and central-bank rate moves. Shock the policy rate, change pricing or launch a campaign — transactions, new accounts, fee income and net interest income recompute instantly.')}
        actions={<>{modeSwitch}<Select label={t('Category')} value={category} onChange={setCategory} options={categoryOptions(false)} /></>}
      />
      {error ? <Failed error={error} /> : (
        <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
          <Panel
            title={t('Scenario levers')}
            subtitle={data ? t('Policy rate {p}% · rate elasticity {e} · avg ticket {k}', { p: policy, e: data.econ.elasticity.toFixed(2), k: money(data.econ.ticket) }) : t('Loading…')}
            action={<Button variant="ghost" size="sm" onClick={() => { setLv(BASE_PRODUCT); setPreset('base'); }} aria-label={t('Reset levers')}><RotateCcw className="h-4 w-4" /></Button>}
            delay={40}
          >
            <Presets presets={PRODUCT_PRESETS} active={preset} onPick={(p) => { setPreset(p.id); setLv({ ...BASE_PRODUCT, horizon: lv.horizon, ...p.levers }); }} />
            <div className="space-y-5">
              <Lever label="Policy rate change" value={lv.rate} min={-10} max={10} step={0.5} onChange={set('rate')} format={(v) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(0)} bp → ${(policy + v).toFixed(1)}%`} hint="Loans and mortgages respond inversely, deposits move with the rate" />
              <Lever label="Pricing (fees / spread)" value={lv.pricing} min={-0.3} max={0.3} step={0.01} onChange={set('pricing')} format={(v) => pct(v, 0, true)} hint="Higher fees earn more per transaction but dampen demand" />
              <Lever label="Campaign intensity" value={lv.campaign} min={0} max={0.5} step={0.05} onChange={set('campaign')} format={(v) => pct(v, 0, true)} hint="Diminishing returns above ~25%" />
              <Lever label="Competitor offer" value={lv.competitor} min={0} max={0.3} step={0.01} onChange={set('competitor')} format={(v) => pct(-v, 0, true)} hint="Share of demand captured by a rival's offer" />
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
                    <Outcome label="Transactions" value={s.transactions} base={b.transactions} fmt={(n) => num(n)} />
                    <Outcome label="New accounts" value={s.newAccounts} base={b.newAccounts} fmt={(n) => num(n)} />
                    <Outcome label="Fee income" value={s.fees} base={b.fees} fmt={(n) => money(n)} />
                    <Outcome label="Net interest income" value={s.nii} base={b.nii} fmt={(n) => money(n)} />
                    <Outcome label="Total revenue" value={s.revenue} base={b.revenue} fmt={(n) => money(n)} />
                  </div>
                )}
              </div>
            </section>
            <Panel title={t('Transactions: actual, ML forecast and your scenario')} subtitle={data ? t('Shaded = 95% prediction interval · backtest WAPE {w}% over {d} held-out days', { w: data.accuracy.wape, d: data.accuracy.days }) : t('Loading…')} delay={120}>
              {isPending || !data ? <Loading h={300} /> : <DemandChart chart={chart} today={data.forecast[0]?.d} unit="txn" />}
            </Panel>
            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
              <Panel title={t('Daily revenue: baseline vs scenario')} subtitle={t('Fee income + net interest income per day (₺)')} delay={160}>
                {isPending || !data ? <Loading h={220} /> : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chart.filter((c) => 'revenue' in c)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                        <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={36} />
                        <YAxis tickFormatter={(v) => `₺${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={56} />
                        <Tooltip content={<ChartTooltip />} />
                        <Line dataKey="baseRevenue" name={t('Baseline revenue')} stroke="var(--chart-axis)" dot={false} strokeDasharray="4 4" isAnimationActive={false} />
                        <Line dataKey="revenue" name={t('Scenario revenue')} stroke="var(--chart-1)" dot={false} strokeWidth={2.5} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Panel>
              <Panel title={t('What drives this forecast')} subtitle={t('Feature importance from the trained model')} delay={200} action={<BrainCircuit className="h-4 w-4 text-primary" />}>
                {isPending || !data ? <Loading h={220} /> : <Drivers data={data} />}
              </Panel>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function ForecastLab() {
  const [mode, setMode] = useUrlParam('mode', 'atm');
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [location, setLocation] = useUrlParam('location', 'ALL');
  const [category, setCategory] = useUrlParam('category', 'Loans');
  const modeSwitch = (
    <Segmented label={t('Model')} value={mode} onChange={setMode} options={[{ value: 'atm', label: t('ATM cash') }, { value: 'product', label: t('Product demand') }]} />
  );
  return (
    <Page>
      {mode === 'product' ? (
        <ProductLab key="p" category={category} setCategory={setCategory} modeSwitch={modeSwitch} />
      ) : (
        <CashLab key="a" region={region} location={location} setRegion={setRegion} setLocation={setLocation} modeSwitch={modeSwitch} />
      )}
    </Page>
  );
}
