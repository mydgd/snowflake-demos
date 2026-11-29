'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Select, money, num, pct, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { BASE_LEVERS, PRESETS, simulate, type Levers } from '@/lib/simulate';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  history: { d: string; actual: number }[];
  forecast: { d: string; fc: number; lo: number; hi: number }[];
  lines: { line_id: number; line_name: string; plant_code: string; line_type: string; cap_weekday: number; capacity_30d: number; forecast_30d: number; utilization: number; min_health: number; max_fail: number | null; worst_machine: string; priority: string; unit_value: number | null; min_cover: number | null }[];
  calendar: { d: string; dow: number; holiday: string | null; shutdown: boolean; factor: number }[];
  wape: number | null;
  features: { feature: string; score: number }[];
};

const FEATURE_LABEL: Record<string, string> = { IS_SHUTDOWN: 'Plant shutdown', IS_SUNDAY: 'Sunday', IS_SATURDAY: 'Saturday', IS_HOLIDAY: 'Public holiday / Bayram' };

function Slider({ label, value, min, max, step = 1, unit, onChange, hint }: { label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void; hint?: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className={cn('font-display font-semibold tabular', value !== 0 && 'text-primary')}>{value > 0 && unit !== ' d' ? '+' : ''}{value}{unit}</span>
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

export function ForecastLab() {
  const [line, setLine] = useUrlParam('line', 'ALL');
  const { data, error, isPending } = useApi<Data>(`/api/forecast?line=${line}`);
  const [lv, setLv] = useState<Levers>(BASE_LEVERS);
  const set = <K extends keyof Levers>(k: K, v: Levers[K]) => setLv((s) => ({ ...s, [k]: v }));

  const sel = useMemo(() => (data ? data.lines.filter((l) => line === 'ALL' || String(l.line_id) === line) : []), [data, line]);
  const days = useMemo(() => {
    if (!data) return [];
    const cal = new Map(data.calendar.map((c) => [c.d, c]));
    return data.forecast.map((f) => ({ d: f.d, dow: cal.get(f.d)?.dow ?? 1, factor: cal.get(f.d)?.factor ?? 1, fc: f.fc, lo: f.lo, hi: f.hi }));
  }, [data]);
  const base = useMemo(() => simulate(days, sel, BASE_LEVERS), [days, sel]);
  const sim = useMemo(() => simulate(days, sel, lv), [days, sel, lv]);
  const chart = useMemo(() => {
    if (!data) return [];
    const hist = data.history.map((h) => ({ d: h.d, actual: h.actual }));
    const fut = sim.days.map((o, i) => ({ d: o.d, fc: o.fc, band: [o.lo, o.hi] as [number, number], scenario: o.demand, capacity: o.capacity, baseCapacity: base.days[i]?.capacity, shortfall: o.shortfall }));
    return [...hist, ...fut];
  }, [data, sim, base]);
  const changed = JSON.stringify(lv) !== JSON.stringify(BASE_LEVERS);

  const lineOptions = [{ value: 'ALL', label: t('All 12 lines') }, ...(data?.lines ?? []).map((l) => ({ value: String(l.line_id), label: l.line_name }))];

  return (
    <Page>
      <Hero
        eyebrow={t('Forecast Lab · SNOWFLAKE.ML.FORECAST + what-if')}
        title={t('What if demand jumps and a press breaks?')}
        lede={data ? t('90-day ML forecast of required output per line (backtest WAPE {w}). Pull the levers — demand, speed, maintenance, supplier, shifts — and see output, backlog and lost value instantly.', { w: data.wape != null ? pct(data.wape) : '—' }) : t('Loading…')}
        actions={<Select label={t('Line')} value={line} onChange={setLine} options={lineOptions} />}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={480} /> : (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <Panel title={t('Levers')} subtitle={t('Scenario vs ML baseline')} action={changed ? <button type="button" onClick={() => setLv(BASE_LEVERS)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><RotateCcw className="h-3.5 w-3.5" />{t('Reset')}</button> : undefined}>
            <div className="mb-5 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" onClick={() => setLv({ ...BASE_LEVERS, ...p.levers })} className="rounded-full border px-2.5 py-1 text-xs hover:border-primary hover:text-primary">{t(p.label)}</button>
              ))}
            </div>
            <div className="space-y-5">
              <Slider label={t('Customer demand')} value={lv.demandPct} min={-30} max={40} unit="%" onChange={(v) => set('demandPct', v)} />
              <Slider label={t('Line speed')} value={lv.speedPct} min={-20} max={20} unit="%" onChange={(v) => set('speedPct', v)} hint={t('Faster runs cost a little quality')} />
              <Slider label={t('Postpone maintenance')} value={lv.maintDelayDays} min={0} max={30} unit=" d" onChange={(v) => set('maintDelayDays', v)} hint={t('Breakdown risk from IoT health: {r}', { r: pct(sim.risk, 0) })} />
              <Slider label={t('Supplier delay')} value={lv.supplierDelayDays} min={0} max={21} unit=" d" onChange={(v) => set('supplierDelayDays', v)} hint={t('Shortest raw-material cover (SAP MARD): {c} days', { c: num(sim.cover, 1) })} />
              <Slider label={t('Scrap rate change')} value={lv.scrapPts} min={-2} max={5} step={0.5} unit=" pt" onChange={(v) => set('scrapPts', v)} />
              <Toggle label={t('Saturday full shift')} on={lv.saturdayShift} onChange={(v) => set('saturdayShift', v)} />
              <Toggle label={t('Sunday shift')} on={lv.sundayShift} onChange={(v) => set('sundayShift', v)} />
            </div>
          </Panel>

          <div className="min-w-0 space-y-6">
            <section className="rise grid gap-5 rounded-2xl bg-panel p-6 text-panel-foreground sm:grid-cols-2 xl:grid-cols-5">
              {[
                [t('Demand · 90d'), num(sim.demand), sim.demand / (base.demand || 1) - 1],
                [t('Output · 90d'), num(sim.output), sim.output / (base.output || 1) - 1],
                [t('Utilization'), pct(sim.utilization, 0), sim.utilization - base.utilization],
                [t('Service level'), pct(sim.serviceLevel, 1), sim.serviceLevel - base.serviceLevel],
                [t('Backlog value at day 90'), money(sim.lostValue), null],
              ].map(([k, v, d]) => (
                <div key={String(k)}>
                  <p className="text-xs text-panel-foreground/60">{String(k)}</p>
                  <p className="mt-1 font-display text-2xl font-semibold tabular">{String(v)}</p>
                  {d != null && changed && <p className={cn('text-xs font-semibold tabular', Number(d) >= 0 ? 'text-signal' : 'text-risk')}>{Number(d) >= 0 ? '+' : ''}{pct(Number(d), 1)} {t('vs baseline')}</p>}
                </div>
              ))}
              <p className="col-span-full text-sm text-panel-foreground/70">
                {sim.firstBacklog
                  ? t('Backlog builds from {d} — {u} units still unmade after 90 days.', { d: shortDate(sim.firstBacklog), u: num(sim.endBacklog) })
                  : t('Capacity covers demand for the whole horizon in this scenario.')}
              </p>
            </section>

            <Panel title={t('Required output: actual, ML forecast and scenario')} subtitle={t('Shaded = 95% interval · lines = scenario capacity (good parts) vs baseline · bars = daily shortfall')}>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                    <YAxis tickFormatter={(v) => formatTick(v)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={48} />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                    <Area dataKey="band" name={t('95% interval')} stroke="none" fill="var(--chart-2)" fillOpacity={0.15} />
                    <Line dataKey="actual" name={t('Actual (SAP)')} stroke="var(--chart-axis)" dot={false} strokeWidth={1.5} />
                    <Line dataKey="fc" name={t('ML forecast')} stroke="var(--chart-2)" dot={false} strokeWidth={2} />
                    {changed && <Line dataKey="scenario" name={t('Scenario demand')} stroke="var(--chart-1)" dot={false} strokeWidth={2} strokeDasharray="5 3" />}
                    <Line dataKey="baseCapacity" name={t('Baseline capacity')} stroke="var(--chart-5)" dot={false} strokeWidth={1} strokeOpacity={0.6} type="stepAfter" />
                    {changed && <Line dataKey="capacity" name={t('Scenario capacity')} stroke="var(--chart-4)" dot={false} strokeWidth={1.5} type="stepAfter" />}
                    <Bar dataKey="shortfall" name={t('Shortfall')} fill="var(--chart-3)" barSize={4} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <div className="grid gap-6 xl:grid-cols-2">
              <Panel title={t('Lines in scope')} subtitle={t('From PRODUCTION_ACTION_PLAN · capacity and machine health')}>
                <ul className="space-y-2 text-sm">
                  {sel.map((l) => (
                    <li key={l.line_id} className="flex items-center gap-3">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', l.priority === 'URGENT' ? 'bg-risk' : l.priority === 'SOON' ? 'bg-warning' : 'bg-success')} />
                      <span className="min-w-0 flex-1 truncate">{l.line_name}</span>
                      <span className="tabular text-muted-foreground">{pct(l.utilization, 0)}</span>
                      <span className={cn('w-10 text-right tabular', l.min_health < 40 ? 'font-semibold text-risk' : l.min_health < 70 && 'text-warning')}>{l.min_health}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">{t('Columns: 30-day utilization · lowest machine health on the line')}</p>
              </Panel>
              <Panel title={t('What drives the forecast')} subtitle={t('EXPLAIN_FEATURE_IMPORTANCE, averaged over lines')}>
                <ul className="space-y-2">
                  {data.features.map((f) => {
                    const max = data.features[0]?.score || 1;
                    return (
                      <li key={f.feature} className="grid grid-cols-[9rem_1fr_3rem] items-center gap-2 text-sm">
                        <span className="truncate">{t(FEATURE_LABEL[f.feature] ?? f.feature)}</span>
                        <span className="h-2 rounded bg-secondary"><span className="block h-2 rounded bg-primary" style={{ width: `${(f.score / max) * 100}%` }} /></span>
                        <span className="text-right text-xs tabular text-muted-foreground">{f.score.toFixed(2)}</span>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
