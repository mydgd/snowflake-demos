'use client';
import type React from 'react';

import { EVENT_STYLE } from '@/app/command-center';
import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Segmented, Select, money, num, pct, platformOptions, shortDate, titleOptions, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  events: { event: string; total: number; users: number; per_user: number }[];
  hourly: { h: string; event: string; n: number }[];
  funnel: { installs: number; tutorial: number; level5: number; level20: number; purchase: number } | null;
  byNetwork: { network: string; installs: number; tutorial: number; level20: number; purchase: number }[];
  cohorts: { week: string; size: number; day: number; r: number }[];
  cohortDays: number[];
  curve: { day: number; retention: number; arpu: number }[];
  engagement: { d: string; dau: number; wau: number; mau: number; stickiness: number }[];
  sessions: { title: string; session_min: number; sessions_per_dau: number }[];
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
      subtitle={t('Weekly install cohorts × days since install · blank = not yet observable')}
      delay={100}
      action={<Segmented label={t('Show')} value={mode} onChange={setMode} options={[{ value: 'pct', label: '%' }, { value: 'n', label: t('Players') }]} />}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-separate border-spacing-1 text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="sticky left-0 bg-card py-1.5 pr-2 text-left font-medium">{t('Install week')}</th>
              <th className="pr-2 text-right font-medium">{t('Players')}</th>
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
                      title={v != null ? `${shortDate(w)} · ${t('Day')} ${d}: ${pct(v, 1)} · ${num(Math.round(v * size))} ${t('players')}` : undefined}>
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
  const [title, setTitle] = useUrlParam('title', 'ALL');
  const [platform, setPlatform] = useUrlParam('platform', 'ALL');
  const { data, error, isPending } = useApi<Data>(`/api/analytics?title=${title}&platform=${platform}`);
  const [event, setEvent] = useState('purchase');

  const hourly = useMemo(() => (data?.hourly ?? []).filter((h) => h.event === event), [data, event]);
  const steps = data?.funnel
    ? [
        { k: 'Install', v: data.funnel.installs },
        { k: 'Tutorial complete', v: data.funnel.tutorial },
        { k: 'Reached level 5', v: data.funnel.level5 },
        { k: 'Reached level 20', v: data.funnel.level20 },
        { k: 'First purchase', v: data.funnel.purchase },
      ]
    : [];
  const top = steps[0]?.v || 1;

  return (
    <Page>
      <Hero
        eyebrow={t('Product Analytics · events, funnels, retention')}
        title={t('How do players move through our games?')}
        lede={t('Amplitude / Mixpanel-style analysis directly on raw device events in Snowflake — no export, no sampling, one copy of the data.')}
        actions={
          <>
            <Select label={t('Title')} value={title} onChange={setTitle} options={titleOptions()} />
            <Select label={t('Platform')} value={platform} onChange={setPlatform} options={platformOptions()} />
          </>
        }
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={520} /> : (
        <>
          <Panel
            title={t('Event segmentation · last 7 days')}
            subtitle={t('Hourly count of the selected event from GAME_EVENTS ({n} events)', { n: num(data.events.reduce((s, e) => s + e.total, 0)) })}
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

          <div className="grid gap-6">
            <Panel title={t('Onboarding → monetization funnel')} subtitle={t('Ordered funnel, install cohorts of the last 6 months')} delay={60}>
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
                <thead className="text-muted-foreground"><tr><th className="py-1 text-left font-medium">{t('Breakdown by UA source')}</th><th className="text-right font-medium">{t('Installs')}</th><th className="text-right font-medium">{t('Tutorial')}</th><th className="text-right font-medium">{t('Level 20')}</th><th className="text-right font-medium">{t('Purchase')}</th></tr></thead>
                <tbody>
                  {data.byNetwork.map((n) => (
                    <tr key={n.network} className="border-t"><td className="py-1.5 font-medium">{n.network}</td><td className="text-right tabular">{num(n.installs)}</td><td className="text-right tabular">{pct(n.tutorial)}</td><td className="text-right tabular">{pct(n.level20)}</td><td className="text-right font-semibold tabular">{pct(n.purchase, 2)}</td></tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>

          <CohortGrid rows={data.cohorts} days={data.cohortDays} />

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t('Retention curve and cumulative ARPU')} subtitle={t('Share of a cohort still active on day N, and revenue per installer to date')} delay={140}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.curve} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="day" tick={CHART_THEME.tick} axisLine={false} tickLine={false} tickFormatter={(d) => `D${d}`} minTickGap={24} />
                    <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={(v) => pct(v, 0)} axisLine={false} tickLine={false} width={44} />
                    <YAxis yAxisId="r" orientation="right" tick={CHART_THEME.tick} tickFormatter={(v) => money(v)} axisLine={false} tickLine={false} width={48} />
                    <Tooltip contentStyle={TIP} labelFormatter={(d) => `${t('Day')} ${d}`} formatter={(v, n) => (n === 'retention' ? [pct(Number(v)), t('Retention')] : [money(Number(v), 2), t('Cumulative ARPU')])} />
                    <Line yAxisId="l" dataKey="retention" stroke="var(--chart-1)" strokeWidth={2.5} dot={false} />
                    <Line yAxisId="r" dataKey="arpu" stroke="var(--chart-3)" strokeWidth={2} dot={false} strokeDasharray="4 3" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('DAU · WAU · MAU')} subtitle={t('Stickiness (DAU/MAU) is the share of monthly players who come back every day')} delay={180}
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

          <Panel title={t('Session depth by title · last 30 days')} subtitle={t('Average session length (min) and sessions per daily active user')} delay={200}>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.sessions} layout="vertical" margin={{ top: 0, right: 24, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                  <XAxis type="number" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="title" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={140} />
                  <Tooltip contentStyle={TIP} formatter={(v, n) => [Number(v).toFixed(1), n === 'session_min' ? t('Avg session (min)') : t('Sessions / DAU')]} />
                  <Bar dataKey="session_min" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="sessions_per_dau" fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </>
      )}
    </Page>
  );
}
