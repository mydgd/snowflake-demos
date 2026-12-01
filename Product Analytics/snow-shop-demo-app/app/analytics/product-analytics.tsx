'use client';
import type React from 'react';

import { EVENT_STYLE } from '@/app/command-center';
import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Segmented, Select, money, num, pct, platformColor, platformOptions, regionOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  events: { event: string; total: number; users: number; per_user: number }[];
  hourly: { h: string; event: string; n: number }[];
  funnel: { signups: number; onboarding: number; first_cart: number; first_order: number; repeat_buyer: number } | null;
  byChannel: { channel: string; signups: number; onboarding: number; first_order: number; repeat_rate: number }[];
  session: { platform: string; sessions: number; viewed: number; carted: number; checkout: number; purchased: number; errors: number }[];
  cohorts: { week: string; size: number; day: number; r: number }[];
  cohortDays: number[];
  curve: { day: number; retention: number; rev: number }[];
  engagement: { d: string; dau: number; wau: number; mau: number; stickiness: number }[];
  ab: { id: number; name: string; platform: string; metric: string; status: string; control_desc: string; treatment_desc: string; users: number; control_rate: number; treatment_rate: number; lift: number; p_value: number; verdict: string }[];
};

const TIP = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };

type Range = { lo: number; hi: number };
/** Heat intensity 0..1: half the overall retention level (day 1 darker than day 90), half the cell's spot within its column (best vs worst cohort). */
function heatK(v: number, col: Range, all: Range) {
  const g = (v - all.lo) / Math.max(all.hi - all.lo, 1e-6);
  const c = col.hi > col.lo ? (v - col.lo) / (col.hi - col.lo) : 0.5;
  return Math.max(0, Math.min(1, 0.55 * g + 0.45 * c));
}
function heatStyle(v: number | null, col: Range, all: Range): React.CSSProperties | undefined {
  if (v == null) return undefined;
  const k = heatK(v, col, all);
  return { background: `color-mix(in oklab, var(--primary) ${Math.round(6 + k * 88)}%, var(--card))`, color: k > 0.5 ? 'var(--primary-foreground)' : undefined };
}

/** Full-width cohort triangle: one row per weekly install cohort, one column per day N. */
function CohortGrid({ rows, days }: { rows: Data['cohorts']; days: number[] }) {
  const [mode, setMode] = useState<'pct' | 'n'>('pct');
  const weeks = Array.from(new Map(rows.map((r) => [r.week, r.size])).entries());
  const cell = new Map(rows.map((r) => [`${r.week}|${r.day}`, r.r]));
  const range = (xs: number[]): Range => (xs.length ? { lo: Math.min(...xs), hi: Math.max(...xs) } : { lo: 0, hi: 1 });
  const all = range(rows.map((r) => r.r));
  const colRange = new Map(days.map((d) => [d, range(rows.filter((r) => r.day === d).map((r) => r.r))]));
  const avg = days.map((d) => {
    const xs = rows.filter((r) => r.day === d);
    const n = xs.reduce((s, r) => s + r.size, 0);
    return n ? xs.reduce((s, r) => s + r.r * r.size, 0) / n : null;
  });
  return (
    <Panel
      title={t('Retention cohorts')}
      subtitle={t('Weekly signup cohorts × days since signup · blank = not yet observable')}
      delay={100}
      action={<Segmented label={t('Show')} value={mode} onChange={setMode} options={[{ value: 'pct', label: '%' }, { value: 'n', label: t('Users') }]} />}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-separate border-spacing-1 text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="sticky left-0 bg-card py-1.5 pr-2 text-left font-medium">{t('Signup week')}</th>
              <th className="pr-2 text-right font-medium">{t('Users')}</th>
              {days.map((d) => <th key={d} className="min-w-[64px] text-center font-medium">{t('Day')} {d}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="font-semibold">
              <td className="sticky left-0 bg-card py-1 pr-2">{t('Weighted average')}</td>
              <td className="pr-2 text-right tabular">{num(weeks.reduce((s, [, n]) => s + n, 0))}</td>
              {avg.map((v, i) => <td key={i} className="rounded-md bg-secondary px-1 py-2 text-center tabular">{v == null ? '' : pct(v, 1)}</td>)}
            </tr>
            {weeks.map(([w, size]) => (
              <tr key={w}>
                <td className="sticky left-0 whitespace-nowrap bg-card py-0.5 pr-2 font-medium">{shortDate(w)}</td>
                <td className="pr-2 text-right tabular text-muted-foreground">{num(size)}</td>
                {days.map((d) => {
                  const v = cell.get(`${w}|${d}`);
                  return (
                    <td key={d} className="rounded-md px-1 py-2 text-center font-semibold tabular" style={heatStyle(v ?? null, colRange.get(d) ?? all, all)}
                      title={v != null ? `${shortDate(w)} · ${t('Day')} ${d}: ${pct(v, 1)} · ${num(Math.round(v * size))} ${t('users')}` : undefined}>
                      {v == null ? '' : mode === 'pct' ? pct(v, 1) : num(Math.round(v * size))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function ProductAnalytics() {
  const [platform, setPlatform] = useUrlParam('platform', 'ALL');
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const { data, error, isPending } = useApi<Data>(`/api/analytics?platform=${encodeURIComponent(platform)}&region=${encodeURIComponent(region)}`);
  const [event, setEvent] = useState('purchase');

  const hourly = useMemo(() => (data?.hourly ?? []).filter((h) => h.event === event), [data, event]);
  const steps = data?.funnel
    ? [
        { k: 'Signup', v: data.funnel.signups },
        { k: 'Onboarding complete', v: data.funnel.onboarding },
        { k: 'First add to cart', v: data.funnel.first_cart },
        { k: 'First order', v: data.funnel.first_order },
        { k: 'Repeat buyer', v: data.funnel.repeat_buyer },
      ]
    : [];
  const top = steps[0]?.v || 1;
  const SESSION_STEPS: { k: keyof Data['session'][number]; label: string }[] = [
    { k: 'sessions', label: 'Sessions' },
    { k: 'viewed', label: 'View item' },
    { k: 'carted', label: 'Add to cart' },
    { k: 'checkout', label: 'Begin checkout' },
    { k: 'purchased', label: 'Purchase' },
  ];

  return (
    <Page>
      <Hero
        eyebrow={t('Analytics · events, funnels, retention, experiments')}
        title={t('How do shoppers move through Snow Shop?')}
        lede={t('Amplitude / Mixpanel-style analysis directly on raw clickstream in Snowflake — no export, no sampling, one copy of the data.')}
        actions={
          <>
            <Select label={t('Platform')} value={platform} onChange={setPlatform} options={platformOptions()} />
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
          </>
        }
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={520} /> : (
        <>
          <Panel
            title={t('Event segmentation · last 7 days')}
            subtitle={t('Hourly count of the selected event from SHOP_EVENTS ({n} events)', { n: num(data.events.reduce((s, e) => s + e.total, 0)) })}
            action={<Segmented label={t('Event')} value={event} onChange={setEvent} options={data.events.map((e) => ({ value: e.event, label: t(EVENT_STYLE[e.event]?.label ?? e.event) }))} />}
          >
            <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={hourly} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="evg" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.5} /><stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} /></linearGradient>
                    </defs>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="h" tick={CHART_THEME.tick} tickFormatter={(h) => shortDate(String(h).slice(0, 10))} minTickGap={60} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                    <Tooltip contentStyle={TIP} labelFormatter={(h) => `${shortDate(String(h).slice(0, 10))} ${String(h).slice(11)}:00`} formatter={(v) => [num(Number(v)), t('Events')]} />
                    <Area dataKey="n" stroke="var(--chart-1)" strokeWidth={2} fill="url(#evg)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-1.5">
                {data.events.map((e) => (
                  <li key={e.event}>
                    <button type="button" onClick={() => setEvent(e.event)} className={cn('flex w-full items-center justify-between rounded-md px-2 py-1.5 text-sm transition-colors', e.event === event ? 'bg-primary/10' : 'hover:bg-secondary')}>
                      <span className={cn('font-medium', EVENT_STYLE[e.event]?.cls)}>{t(EVENT_STYLE[e.event]?.label ?? e.event)}</span>
                      <span className="text-xs tabular text-muted-foreground">{num(e.total)} · {num(e.users)} {t('users')} · {e.per_user}/{t('user')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t('Customer lifecycle funnel')} subtitle={t('Ordered funnel, signup cohorts of the last 6 full months')} delay={60}>
              <div className="space-y-3">
                {steps.map((s, i) => (
                  <div key={s.k}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium">{i + 1}. {t(s.k)}</span>
                      <span className="tabular">
                        {num(s.v)} · <span className="font-semibold">{pct(s.v / top)}</span>
                        {i > 0 && <span className="ml-2 text-xs text-muted-foreground">{t('step')} {pct(s.v / (steps[i - 1].v || 1), 0)}</span>}
                      </span>
                    </div>
                    <div className="mt-1 h-6 overflow-hidden rounded-md bg-secondary">
                      <div className="h-full rounded-md transition-all duration-700" style={{ width: `${(100 * s.v) / top}%`, background: `color-mix(in oklab, var(--chart-1) ${100 - i * 12}%, var(--chart-2))` }} />
                    </div>
                  </div>
                ))}
              </div>
              <table className="mt-5 w-full text-xs">
                <thead className="text-muted-foreground"><tr><th className="py-1 text-left font-medium">{t('Breakdown by acquisition channel')}</th><th className="text-right font-medium">{t('Signups')}</th><th className="text-right font-medium">{t('Onboarding')}</th><th className="text-right font-medium">{t('First order')}</th><th className="text-right font-medium">{t('Repeat')}</th></tr></thead>
                <tbody>
                  {data.byChannel.map((n) => (
                    <tr key={n.channel} className="border-t"><td className="py-1.5 font-medium">{t(n.channel)}</td><td className="text-right tabular">{num(n.signups)}</td><td className="text-right tabular">{pct(n.onboarding)}</td><td className="text-right font-semibold tabular">{pct(n.first_order)}</td><td className="text-right tabular">{pct(n.repeat_rate)}</td></tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title={t('Session funnel · last 7 days')} subtitle={t('Share of sessions reaching each step, by platform · from SHOP_EVENTS')} delay={80}>
              <div className="space-y-4">
                {data.session.map((p) => (
                  <div key={p.platform}>
                    <div className="mb-1.5 flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 font-semibold"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: platformColor(p.platform) }} />{p.platform}</span>
                      <span className="text-xs tabular text-muted-foreground">{t('{n} sessions · {e} checkout errors ({r} of checkouts)', { n: num(p.sessions), e: num(p.errors), r: pct(p.errors / (p.checkout || 1), 1) })}</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {SESSION_STEPS.map((st, i) => {
                        const v = Number(p[st.k]);
                        const share = v / (p.sessions || 1);
                        const step = i ? v / (Number(p[SESSION_STEPS[i - 1].k]) || 1) : 1;
                        return (
                          <div key={st.k} className="rounded-md border p-2" title={`${t(st.label)}: ${num(v)}`}>
                            <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground">{t(st.label)}</p>
                            <p className="font-display text-lg font-semibold tabular">{pct(share, share < 0.1 ? 1 : 0)}</p>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${100 * share}%`, background: platformColor(p.platform) }} /></div>
                            {i > 0 && <p className={cn('mt-1 text-[10px] tabular', step < 0.4 ? 'text-risk' : 'text-muted-foreground')}>{t('step')} {pct(step, 0)}</p>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <CohortGrid rows={data.cohorts} days={data.cohortDays} />

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t('Retention curve and cumulative revenue per user')} subtitle={t('Share of a signup cohort still active on day N, and revenue per signup to date (platform filter only)')} delay={140}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.curve} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="day" tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={(d) => `D${d}`} minTickGap={24} />
                    <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={(v) => pct(v, 0)} axisLine={false} tickLine={false} width={44} />
                    <YAxis yAxisId="r" orientation="right" tick={CHART_THEME.tick} tickFormatter={(v) => money(v)} axisLine={false} tickLine={false} width={48} />
                    <Tooltip contentStyle={TIP} labelFormatter={(d) => `${t('Day')} ${d}`} formatter={(v, n) => (n === 'retention' ? [pct(Number(v)), t('Retention')] : [money(Number(v), 2), t('Cumulative revenue / user')])} />
                    <Line yAxisId="l" dataKey="retention" stroke="var(--chart-1)" strokeWidth={2.5} dot={false} />
                    <Line yAxisId="r" dataKey="rev" stroke="var(--chart-3)" strokeWidth={2} dot={false} strokeDasharray="4 3" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('DAU · WAU · MAU')} subtitle={t('Stickiness (DAU/MAU) is the share of monthly shoppers who come back every day (platform filter only)')} delay={180}
              action={data.engagement.length ? <span className="font-display text-lg font-semibold tabular text-primary">{pct(data.engagement[data.engagement.length - 1].stickiness)}</span> : undefined}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.engagement} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                    <Tooltip contentStyle={TIP} labelFormatter={(l) => shortDate(String(l))} formatter={(v, n) => [num(Number(v)), String(n).toUpperCase()]} />
                    <Line dataKey="mau" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
                    <Line dataKey="wau" stroke="var(--chart-5)" strokeWidth={2} dot={false} />
                    <Line dataKey="dau" stroke="var(--chart-1)" strokeWidth={2.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          <Panel title={t('A/B experiments')} subtitle={t('Primary metric per variant with a two-proportion z-test · from V_AB_RESULTS')} delay={200}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-xs text-muted-foreground"><tr>
                  {['Experiment', 'Platform', 'Primary metric', 'Users', 'Control', 'Treatment', 'Lift', 'p-value', 'Verdict'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i >= 3 && i <= 7 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
                </tr></thead>
                <tbody>
                  {data.ab.map((x) => (
                    <tr key={x.id} className="border-t align-top">
                      <td className="py-2 pr-2"><p className="font-semibold">{t(x.name)}</p><p className="text-xs text-muted-foreground">{t(x.control_desc)} → {t(x.treatment_desc)} · {t(x.status)}</p></td>
                      <td className="pr-2">{x.platform}</td>
                      <td className="pr-2 text-xs">{t(x.metric)}</td>
                      <td className="text-right tabular">{num(x.users)}</td>
                      <td className="text-right tabular">{pct(x.control_rate)}</td>
                      <td className="text-right tabular">{pct(x.treatment_rate)}</td>
                      <td className={cn('text-right font-semibold tabular', x.lift >= 0 ? 'text-success' : 'text-risk')}>{pct(x.lift, 1, true)}</td>
                      <td className="text-right tabular">{x.p_value < 0.001 ? '< 0.001' : x.p_value.toFixed(3)}</td>
                      <td className="pl-3"><span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', x.verdict === 'Treatment wins' ? 'bg-success/15 text-success' : x.verdict === 'Control wins' ? 'bg-risk/15 text-risk' : 'bg-secondary text-muted-foreground')}>{t(x.verdict)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </Page>
  );
}
