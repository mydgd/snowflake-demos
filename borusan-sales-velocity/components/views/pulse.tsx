'use client';

import { CHART_THEME, formatTick, getYAxisWidth } from '@/components/chart-utils';
import { Eyebrow, Hero, Kpi, Panel } from '@/components/kit';
import { isoDay, useT } from '@/components/lang-provider';
import { Empty, ErrorState, getJson } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AS_OF } from '@/lib/constants';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bot, CalendarClock, Car, Gauge, Sparkles, Timer, TrendingUp } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Pulse = {
  kpi: { listings: number; sellThrough: number; rate7: number; rate7Borusan: number; rate7Market: number; medianDays: number | null; avgPred: number | null };
  monthly: { month: string; sales: number; realUnits: number; rateBorusan: number; rateMarket: number }[];
  calendar: { period: string; listings: number; rate: number }[];
  brands: { brand: string; isBorusan: boolean; listings: number; rate7: number; medianDays: number }[];
};

/** Tooltip styled like the service app's (rounded, blurred popover). */
export function Tip({ active, payload, label, fmt }: { active?: boolean; payload?: any[]; label?: string; fmt?: (v: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      {label != null && <p className="mb-1 font-semibold">{label}</p>}
      {payload.map((p) => (
        <p key={p.dataKey ?? p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-sm" style={{ background: p.color ?? p.payload?.fill }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="num ml-auto pl-3 font-semibold">{fmt ? fmt(Number(p.value)) : Number(p.value).toLocaleString()}</span>
        </p>
      ))}
    </div>
  );
}

export function PulseView({ go }: { go: (tab: 'scorer' | 'advisor' | 'inventory') => void }) {
  const { t, fmtPct, fmtNum, fmtMonth, fmtDate } = useT();
  const q = useQuery({ queryKey: ['pulse'], queryFn: () => getJson<Pulse>('/api/pulse'), staleTime: 10 * 60_000 });

  if (q.error) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />;
  const d = q.data;
  const k = d?.kpi;
  const months = (d?.monthly ?? []).map((m) => ({ ...m, month: isoDay(m.month), label: fmtMonth(m.month) }));
  const brands = d?.brands ?? [];
  const maxRate = Math.max(...brands.map((b) => b.rate7 ?? 0), 0.01);
  const order = ['PRE_BAYRAM', 'NORMAL', 'BAYRAM'];
  const cal = [...(d?.calendar ?? [])].sort((a, b) => order.indexOf(a.period) - order.indexOf(b.period));
  const calMax = Math.max(...cal.map((c) => c.rate), 0.01);
  const calColor: Record<string, string> = { PRE_BAYRAM: 'var(--risk-dusuk)', NORMAL: 'var(--chart-2)', BAYRAM: 'var(--risk-kritik)' };

  return (
    <div className="space-y-6">
      <Hero>
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-end">
          <div className="min-w-0">
            <Eyebrow icon={Sparkles}>{t('nav.pulse')} · {fmtDate(AS_OF)}</Eyebrow>
            <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight sm:text-4xl">{t('pulse.heroTitle')}</h1>
            <p className="num mt-4 text-5xl font-bold tracking-tight text-white sm:text-6xl">
              {k ? fmtPct(k.rate7) : <span className="inline-block h-14 w-48 animate-pulse rounded-xl bg-white/10" />}
            </p>
            <p className="mt-3 max-w-xl text-sm text-white/70">
              {k ? t('pulse.headlineSub', { borusan: fmtPct(k.rate7Borusan), market: fmtPct(k.rate7Market) }) : '\u00a0'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button size="lg" className="rounded-full shadow-lg shadow-[#f26522]/30" onClick={() => go('scorer')}>
              {t('pulse.ctaScore')} <ArrowRight className="h-4 w-4" />
            </Button>
            <Button size="lg" variant="outline" className="rounded-full border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white" onClick={() => go('advisor')}>
              <Bot className="h-4 w-4" /> {t('pulse.ctaAsk')}
            </Button>
          </div>
        </div>
      </Hero>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi accent label={t('pulse.kpi.listings')} value={k?.listings} format={(n) => fmtNum(n)} icon={Car} hint={k ? t('pulse.kpi.listingsHint') : undefined} />
        <Kpi label={t('pulse.kpi.sellThrough')} value={k ? k.sellThrough * 100 : null} format={(n) => fmtPct(n / 100)} icon={TrendingUp} hint={t('pulse.kpi.sellThroughHint')} />
        <Kpi label={t('pulse.kpi.medianDays')} value={k?.medianDays} format={(n) => `${fmtNum(n)} ${t('common.days')}`} icon={Timer} hint={t('pulse.kpi.medianHint')} />
        <Kpi label={t('pulse.kpi.pred')} value={k?.avgPred != null ? k.avgPred * 100 : null} format={(n) => fmtPct(n / 100)} icon={Gauge} hint="SOLD_7D_CLASSIFIER V1" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Panel title={t('pulse.trend.title')} subtitle={t('pulse.trend.sub')}>
          {!d ? <Skeleton className="h-72 w-full rounded-xl" /> : (
            <div className="h-72" role="img" aria-label={t('pulse.trend.title')}>
              <ResponsiveContainer>
                <ComposedChart data={months} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--brand-primary)" stopOpacity={0.45} />
                      <stop offset="100%" stopColor="var(--brand-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="label" tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                  <YAxis yAxisId="l" tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={formatTick} width={getYAxisWidth(months, 'sales')} />
                  <YAxis yAxisId="r" orientation="right" tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={formatTick} width={getYAxisWidth(months, 'realUnits')} />
                  <Tooltip content={<Tip fmt={(v) => fmtNum(v)} />} />
                  <Area yAxisId="l" dataKey="sales" name={t('pulse.trend.sales')} stroke="var(--brand-primary)" fill="url(#salesFill)" strokeWidth={2} isAnimationActive={false} />
                  <Line yAxisId="r" dataKey="realUnits" name={t('pulse.trend.real')} stroke="var(--chart-2)" dot={false} strokeWidth={1.75} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-primary" />{t('pulse.trend.sales')}</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-chart-2" />{t('pulse.trend.real')}</span>
          </div>
        </Panel>

        <Panel title={t('pulse.calendar.title')} subtitle={t('pulse.calendar.sub')} action={<CalendarClock className="h-4 w-4 text-primary" />}>
          {!d ? <Skeleton className="h-40 w-full rounded-xl" /> : (
            <ul className="space-y-4">
              {cal.map((c) => (
                <li key={c.period}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span>{t(`pulse.period.${c.period}` as 'pulse.period.NORMAL')}</span>
                    <span className="num font-semibold">{fmtPct(c.rate)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${(c.rate / calMax) * 100}%`, background: calColor[c.period] }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-2 mt-6 text-xs font-medium uppercase tracking-wider text-muted-foreground">{t('pulse.rate.title')}</h3>
          {d && (
            <div className="h-32" role="img" aria-label={t('pulse.rate.title')}>
              <ResponsiveContainer>
                <LineChart data={months.filter((m) => m.month >= '2024-01-01')} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <XAxis dataKey="label" tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                  <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={44} domain={['auto', 'auto']} tickFormatter={(v) => fmtPct(v, 0)} />
                  <Tooltip content={<Tip fmt={(v) => fmtPct(v)} />} />
                  <Line dataKey="rateBorusan" name={t('common.borusan')} stroke="var(--borusan)" dot={false} strokeWidth={2} isAnimationActive={false} />
                  <Line dataKey="rateMarket" name={t('common.market')} stroke="var(--muted-foreground)" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-borusan" />{t('common.borusan')}</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-muted-foreground" />{t('common.market')}</span>
          </div>
        </Panel>
      </div>

      <Panel
        title={t('pulse.brands.title')}
        subtitle={t('pulse.brands.sub')}
        action={<Button variant="ghost" size="sm" className="rounded-full text-primary" onClick={() => go('inventory')}>{t('nav.inventory')} <ArrowRight className="h-3.5 w-3.5" /></Button>}
      >
        {!d ? <Skeleton className="h-48 w-full rounded-xl" /> : brands.length === 0 ? <Empty /> : (
          <ol className="grid gap-x-10 gap-y-2.5 sm:grid-cols-2">
            {brands.map((b) => (
              <li key={b.brand} className="grid grid-cols-[8rem_1fr_4.5rem] items-center gap-3 text-sm">
                <span className={`truncate ${b.isBorusan ? 'font-semibold text-primary' : ''}`}>{b.brand}</span>
                <span className="h-2 overflow-hidden rounded-full bg-muted" title={`${fmtNum(b.listings)} ${t('pulse.brands.listings')}`}>
                  <span className="block h-full rounded-full" style={{ width: `${((b.rate7 ?? 0) / maxRate) * 100}%`, background: b.isBorusan ? 'var(--brand-primary)' : 'var(--chart-2)' }} />
                </span>
                <span className="num text-right font-medium">{fmtPct(b.rate7)}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
