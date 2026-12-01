'use client';

import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Segmented, Select, money, num, pct, platformOptions, regionOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { BASE_LEVERS, PRESETS, simulate, type Base, type Levers } from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  history: { d: string; orders: number; revenue: number }[];
  forecast: { d: string; orders: number; ord_lo: number; ord_hi: number; revenue: number; rev_lo: number; rev_hi: number }[];
  wape: number | null;
  features: { feature: string; score: number }[];
  base: Base;
};

const FEATURE_LABEL: Record<string, string> = { IS_WEEKEND: 'Weekend', EVENT_MULT: 'Shopping event intensity', CAMPAIGN_ACTIVE: 'Campaign active' };
const TIP = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };

function Slider({ label, value, min, max, step = 1, unit, onChange, hint }: { label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void; hint?: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className={cn('font-display font-semibold tabular', value !== 0 && 'text-highlight')}>{value > 0 && unit === '%' ? '+' : ''}{value}{unit}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-[var(--primary)]" />
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className={cn('flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm transition-colors', on ? 'border-primary/60 bg-primary/10' : 'hover:bg-secondary')}>
      <span className="font-medium">{label}</span>
      <span className={cn('h-5 w-9 rounded-full p-0.5 transition-colors', on ? 'bg-primary' : 'bg-muted')}><span className={cn('block h-4 w-4 rounded-full bg-background transition-transform', on && 'translate-x-4')} /></span>
    </button>
  );
}

function Outcome({ label, value, base, fmt, inverse }: { label: string; value: number; base: number; fmt: (n: number) => string; inverse?: boolean }) {
  const d = base ? value / base - 1 : 0;
  const good = inverse ? d <= 0 : d >= 0;
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{label}</p>
      <p className="font-display text-2xl font-semibold tabular">{fmt(value)}</p>
      <p className={cn('text-xs font-semibold tabular', Math.abs(d) < 0.0005 ? 'text-panel-foreground/50' : good ? 'text-success' : 'text-risk')}>
        {Math.abs(d) < 0.0005 ? t('= baseline') : `${pct(d, 1, true)} ${t('vs baseline')}`}
      </p>
    </div>
  );
}

export function ForecastLab() {
  const [platform, setPlatform] = useUrlParam('platform', 'ALL');
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const { data, error, isPending } = useApi<Data>(`/api/forecast?platform=${encodeURIComponent(platform)}&region=${encodeURIComponent(region)}`);
  const [lv, setLv] = useState<Levers>(BASE_LEVERS);
  const [series, setSeries] = useState<'revenue' | 'orders'>('revenue');
  const set = <K extends keyof Levers>(k: K, v: Levers[K]) => setLv((s) => ({ ...s, [k]: v }));

  const sim = useMemo(() => (data ? simulate(data.forecast, data.base, lv) : null), [data, lv]);
  const chart = useMemo(() => {
    if (!data || !sim) return [];
    const hist = data.history.map((h) => ({ d: h.d, actual: series === 'revenue' ? h.revenue : h.orders }));
    const fut = sim.days.map((o) => ({
      d: o.d,
      fc: series === 'revenue' ? o.revenue : o.orders,
      band: series === 'revenue' ? [o.rev_lo, o.rev_hi] : [o.ord_lo, o.ord_hi],
      scenario: series === 'revenue' ? o.simRevenue : o.simOrders,
    }));
    return [...hist, ...fut];
  }, [data, sim, series]);
  const weekly = useMemo(() => {
    if (!sim) return [];
    const w: { w: string; delta: number; margin: number }[] = [];
    sim.days.forEach((o, i) => {
      const k = Math.floor(i / 7);
      if (!w[k]) w[k] = { w: o.d, delta: 0, margin: 0 };
      w[k].delta += o.simRevenue - o.revenue;
      w[k].margin += o.simMargin - o.baseMargin;
    });
    return w;
  }, [sim]);
  const changed = JSON.stringify(lv) !== JSON.stringify(BASE_LEVERS);
  const fmt = series === 'revenue' ? (v: number) => money(v) : (v: number) => num(v);
  const utilCls = (u: number | null) => (u == null ? '' : u >= 1 ? 'text-risk' : u >= 0.8 ? 'text-warning' : 'text-success');

  return (
    <Page>
      <Hero
        eyebrow={t('Forecast Lab · SNOWFLAKE.ML.FORECAST + what-if')}
        title={t('What if we run a 25% sale and checkout slows down?')}
        lede={data ? t('90-day ML forecast of orders and revenue per region and platform (backtest WAPE {w}). Pull the levers — discount, campaign spend, push, releases, latency, outages — and see orders, margin and checkout load instantly.', { w: data.wape != null ? pct(data.wape) : '—' }) : t('Loading…')}
        actions={
          <>
            <Select label={t('Platform')} value={platform} onChange={setPlatform} options={platformOptions()} />
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
          </>
        }
      />
      {error ? <Failed error={error} /> : isPending || !data || !sim ? <Loading h={480} /> : (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <Panel title={t('Levers')} subtitle={t('Scenario vs ML baseline')} action={changed ? <button type="button" onClick={() => setLv(BASE_LEVERS)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><RotateCcw className="h-3.5 w-3.5" />{t('Reset')}</button> : undefined}>
            <div className="space-y-5">
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button key={p.id} type="button" onClick={() => setLv({ ...BASE_LEVERS, ...p.levers })} className="rounded-full border px-2.5 py-1 text-xs transition-colors hover:border-primary/60 hover:bg-primary/10">{t(p.label)}</button>
                ))}
              </div>
              <Slider label={t('Sitewide discount')} value={lv.discountPct} min={0} max={40} step={5} unit="%" onChange={(v) => set('discountPct', v)} hint={t('Price elasticity {e} · gross margin today {m}', { e: (data.base.elasticity ?? 0).toFixed(2), m: pct(data.base.margin_pct, 0) })} />
              <Slider label={t('Campaign spend')} value={lv.campaignPct} min={-50} max={100} step={10} unit="%" onChange={(v) => set('campaignPct', v)} hint={t('Today {s}/day · CAC {c}', { s: money(data.base.spend_day), c: money(data.base.cac, 2) })} />
              <Slider label={t('Push volume')} value={lv.pushPct} min={-50} max={100} step={10} unit="%" onChange={(v) => set('pushPct', v)} hint={t('More sessions now, unsubscribes later')} />
              <Slider label={t('Release conversion uplift')} value={lv.releasePct} min={0} max={10} unit="%" onChange={(v) => set('releasePct', v)} hint={t('From day 7 — e.g. ship an A/B winner')} />
              <Slider label={t('Extra checkout latency')} value={lv.latencyMs} min={0} max={800} step={50} unit=" ms" onChange={(v) => set('latencyMs', v)} hint={t('About -1.2% conversion per 100 ms')} />
              <Slider label={t('Checkout outage')} value={lv.outageHours} min={0} max={12} unit=" h" onChange={(v) => set('outageHours', v)} hint={t('Hits on day 5, churns a slice of shoppers')} />
              <Toggle label={t('Competitor promo (14 days)')} on={lv.competitor} onChange={(v) => set('competitor', v)} />
            </div>
          </Panel>

          <div className="min-w-0 space-y-6">
            <section className="rise relative overflow-hidden rounded-2xl bg-panel p-6 text-panel-foreground">
              <div className="bg-dotgrid absolute inset-0 opacity-50" />
              <div className="relative grid grid-cols-2 gap-5 sm:grid-cols-5">
                <Outcome label={t('Revenue · 90 days')} value={sim.revenue} base={sim.baseRevenue} fmt={(v) => money(v)} />
                <Outcome label={t('Orders · 90 days')} value={sim.orders} base={sim.baseOrders} fmt={(v) => num(v)} />
                <Outcome label={t('Gross margin')} value={sim.margin} base={sim.baseMargin} fmt={(v) => money(v)} />
                <Outcome label={t('Contribution after marketing')} value={sim.contribution} base={sim.baseContribution} fmt={(v) => money(v)} />
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{t('Peak checkout load')}</p>
                  <p className={cn('font-display text-2xl font-semibold tabular', utilCls(sim.peakUtil))}>{sim.peakUtil == null ? '—' : pct(sim.peakUtil, 0)}</p>
                  <p className="text-xs text-panel-foreground/50">{t('baseline {b} · peak {d}', { b: sim.basePeakUtil == null ? '—' : pct(sim.basePeakUtil, 0), d: sim.peakDay ? shortDate(sim.peakDay) : '—' })}</p>
                </div>
              </div>
            </section>

            <Panel title={t('Actual, ML forecast and scenario')} subtitle={t('Band = forecast prediction interval · dashed = your scenario')} action={<Segmented label={t('Series')} value={series} onChange={setSeries} options={[{ value: 'revenue', label: t('Revenue') }, { value: 'orders', label: t('Orders') }]} />}>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chart} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => (series === 'revenue' ? `$${formatTick(v)}` : formatTick(v))} axisLine={false} tickLine={false} width={52} />
                    <Tooltip contentStyle={TIP} labelFormatter={(l) => shortDate(String(l))} formatter={(v, n) => [Array.isArray(v) ? `${fmt(Number(v[0]))} – ${fmt(Number(v[1]))}` : fmt(Number(v)), n === 'actual' ? t('Actual') : n === 'fc' ? t('ML forecast') : n === 'band' ? t('Interval') : t('Scenario')]} />
                    <Area dataKey="band" stroke="none" fill="var(--chart-2)" fillOpacity={0.15} />
                    <Line dataKey="actual" stroke="var(--foreground)" strokeWidth={1.8} dot={false} />
                    <Line dataKey="fc" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
                    <Line dataKey="scenario" stroke="var(--chart-1)" strokeWidth={2.5} strokeDasharray="6 3" dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <div className="grid gap-6 md:grid-cols-2">
              <Panel title={t('Weekly impact vs baseline')} subtitle={t('Scenario minus ML forecast, per week: revenue and gross margin')}>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={weekly} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="w" tick={CHART_THEME.tick} tickFormatter={shortDate} axisLine={false} tickLine={false} />
                      <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => `$${formatTick(v)}`} axisLine={false} tickLine={false} width={48} />
                      <Tooltip contentStyle={TIP} labelFormatter={(l) => `${t('Week of')} ${shortDate(String(l))}`} formatter={(v, n) => [money(Number(v)), n === 'margin' ? t('Margin impact') : t('Revenue impact')]} />
                      <Bar dataKey="delta" radius={[3, 3, 0, 0]} fill="var(--chart-1)" />
                      <Bar dataKey="margin" radius={[3, 3, 0, 0]} fill="var(--chart-3)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
              <Panel title={t('What drives the forecast')} subtitle={t('Feature importance from the ML.FORECAST model')}>
                <ul className="space-y-3">
                  {data.features.map((f) => {
                    const max = Math.max(...data.features.map((x) => x.score), 0.0001);
                    return (
                      <li key={f.feature}>
                        <div className="flex justify-between text-sm"><span>{t(FEATURE_LABEL[f.feature] ?? f.feature)}</span><span className="tabular text-muted-foreground">{f.score.toFixed(3)}</span></div>
                        <div className="mt-1 h-2 rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${(100 * f.score) / max}%` }} /></div>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-4 text-xs text-muted-foreground">{t('Trend and weekly seasonality are learned automatically on top of these calendar and campaign features.')}</p>
              </Panel>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
