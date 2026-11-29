'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Kpi, Loading, Page, Panel, dollars, money, num, pct, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useLive } from '@/components/live-provider';
import { cn } from '@/lib/utils';
import { AlertTriangle, Banknote, ShieldAlert, Snowflake, Thermometer, Users } from 'lucide-react';
import Link from 'next/link';
import { MAP_H, MAP_W, NEIGHBOUR_PATHS, PROVINCE_BORDERS, TURKEY_PATH, projX, projY } from '@/lib/turkey-map';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Overview = {
  kpis: { rev: number; rev_prev: number; accts: number; accts_prev: number; txns: number; txns_prev: number };
  trend: { d: string; rev: number; rev_ly: number | null; holiday: string | null }[];
  branches: { branch_id: number; branch_name: string; city: string; region: string; branch_format: string; lat: number; lon: number; rev: number; growth: number }[];
  cash: { cash_out: number; low: number; idle: number; total: number; at_risk: number; cash: number; idle_cost: number };
  asOf: string;
};

function LiveHero() {
  const { feed, live } = useLive();
  const tot = feed?.totals;
  const per = feed?.perMinute ?? [];
  return (
    <section className="rise relative overflow-hidden rounded-2xl bg-panel text-panel-foreground">
      <div className="bg-dotgrid pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative grid gap-0 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-signal">
            <span className={cn('h-2 w-2 rounded-full bg-signal', live && 'pulse-dot')} />
            {t('Live across 16 branches & 64 ATMs · rolling 24h')}
          </div>
          <p className="mt-4 font-display text-6xl font-semibold leading-none tracking-tight tabular sm:text-7xl lg:text-8xl">
            {tot ? <AnimatedNumber value={Number(tot.revenue)} format={dollars} /> : '$—'}
          </p>
          <p className="mt-3 max-w-xl text-sm text-panel-foreground/70">
            {t('Card, ATM, transfer and FX volume streaming in from every channel — generated in Snowflake every 5 seconds while this screen is open')}
            {live ? '' : t(' (paused)')}.
          </p>
          <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-white/10 pt-5">
            {[
              [t('Transactions'), tot ? num(tot.txns) : '—'],
              [t('ATM cash out'), tot ? money(tot.atm_cash) : '—'],
              [t('Fraud flags'), tot ? num(tot.flagged) : '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-panel-foreground/60">{k}</dt>
                <dd className="mt-1 font-display text-xl font-semibold tabular sm:text-2xl">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 h-28" aria-label="Volume per minute, last 30 minutes">
            {per.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={per} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="liveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#e8c25a" stopOpacity={0.55} />
                      <stop offset="100%" stopColor="#e8c25a" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="minute" tick={{ fill: 'rgba(238,241,246,.5)', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={40} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="revenue" name={t('Volume / min (₺)')} stroke="#e8c25a" strokeWidth={2} fill="url(#liveFill)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-10 text-center text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
        </div>
        <div className="min-w-0 border-t border-white/10 p-5 sm:p-6 lg:border-l lg:border-t-0">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-panel-foreground/60">{t('Transaction stream')}</p>
          <ul className="mt-3 space-y-1" aria-live="polite">
            {(feed?.recent ?? []).slice(0, 11).map((r) => (
              <li key={r.txn_id} className={cn('flash-in flex items-center gap-3 rounded-md px-2 py-1.5 text-sm', r.is_flagged && 'bg-risk/15')}>
                <span className="w-16 shrink-0 font-mono text-[11px] text-panel-foreground/50">{r.ts}</span>
                <span className="min-w-0 flex-1 truncate">
                  {r.is_flagged && <ShieldAlert className="mr-1 inline h-3.5 w-3.5 text-risk" aria-label={t('Fraud flag')} />}
                  <span className="text-panel-foreground/90">{t(r.txn_type)}</span>
                  <span className="text-panel-foreground/50"> · {r.city} · {t(r.merchant_category ?? r.channel)}</span>
                </span>
                <span className={cn('shrink-0 font-semibold tabular', r.is_flagged ? 'text-risk' : 'text-signal')}>{money(r.revenue)}</span>
              </li>
            ))}
            {!feed && <li className="text-sm text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function BranchConstellation({ branches }: { branches: Overview['branches'] }) {
  const [hover, setHover] = useState<Overview['branches'][number] | null>(null);
  const max = Math.max(...branches.map((s) => s.rev), 1);
  // Bubbles start at the true location and are pushed apart so branches in the same city stay readable.
  const pts = useMemo(() => {
    const p = branches.map((b) => ({ b, ox: projX(b.lon), oy: projY(b.lat), x: projX(b.lon), y: projY(b.lat), r: 9 + Math.sqrt(b.rev / max) * 16 }));
    for (let it = 0; it < 120; it++)
      for (let i = 0; i < p.length; i++)
        for (let j = i + 1; j < p.length; j++) {
          const dx = p[j].x - p[i].x || 0.01, dy = p[j].y - p[i].y || 0.01;
          const d = Math.hypot(dx, dy), min = p[i].r + p[j].r + 3;
          if (d < min) { const k = (min - d) / 2 / d; p[i].x -= dx * k; p[i].y -= dy * k; p[j].x += dx * k; p[j].y += dy * k; }
        }
    return p;
  }, [branches, max]);
  const labelled = new Set<string>();
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="h-auto w-full rounded-lg" role="img" aria-label="Map of Türkiye with branches sized by 30-day revenue and colored by growth">
        <rect width={MAP_W} height={MAP_H} fill="var(--secondary)" opacity={0.35} />
        {NEIGHBOUR_PATHS.map((n) => (
          <path key={n.name} d={n.d} fill="var(--card)" stroke="var(--chart-grid)" strokeWidth={0.8} />
        ))}
        <path d={TURKEY_PATH} fill="var(--secondary)" />
        <path d={PROVINCE_BORDERS} fill="none" stroke="var(--chart-axis)" strokeOpacity={0.35} strokeWidth={0.7} strokeLinejoin="round" />
        <path d={TURKEY_PATH} fill="none" stroke="var(--chart-1)" strokeOpacity={0.55} strokeWidth={1.3} strokeLinejoin="round" />
        {pts.map(({ b, ox, oy, x, y, r }) => {
          const up = b.growth >= 0;
          const color = up ? 'var(--chart-1)' : 'var(--chart-3)';
          return (
            <Link key={b.branch_id} href={`/twin?branch=${b.branch_id}`} aria-label={`${b.branch_name}: ${money(b.rev)}, ${pct(b.growth, 1, true)}`}>
              <g onMouseEnter={() => setHover(b)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(b)} className="cursor-pointer">
                {(Math.abs(x - ox) > 2 || Math.abs(y - oy) > 2) && <line x1={ox} y1={oy} x2={x} y2={y} stroke={color} strokeOpacity={0.5} strokeWidth={1} />}
                <circle cx={ox} cy={oy} r={2.2} fill={color} />
                <circle cx={x} cy={y} r={r + 5} fill={color} opacity={0.14} />
                <circle cx={x} cy={y} r={r} fill={color} opacity={0.9} stroke="var(--card)" strokeWidth={2} />
              </g>
            </Link>
          );
        })}
        {/* city labels on top: below the lowest bubble of each city */}
        {pts.map(({ b, x, y, r }) => {
          const city = pts.filter((q) => q.b.city === b.city);
          const low = city.reduce((m, q) => (q.y + q.r > m.y + m.r ? q : m));
          if (labelled.has(b.city) || low.b.branch_id !== b.branch_id) return null;
          labelled.add(b.city);
          const cx = city.reduce((t2, q) => t2 + q.x, 0) / city.length;
          return (
            <text key={`l-${b.city}`} x={cx} y={y + r + 15} textAnchor="middle" fontSize="13" fontWeight={600} fill="var(--foreground)" fillOpacity={0.85} stroke="var(--card)" strokeWidth={3.5} style={{ paintOrder: 'stroke', pointerEvents: 'none' }}>
              {b.city}
            </text>
          );
        })}
      </svg>
      {hover && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
          <p className="font-semibold">{hover.branch_name}</p>
          <p className="text-muted-foreground">{t(hover.branch_format)} · {t(hover.region)}</p>
          <p className="mt-1 tabular">
            {money(hover.rev)} <Delta value={hover.growth} />
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">{t("Click to see this branch's ATMs on the map")}</p>
        </div>
      )}
    </div>
  );
}

export function CommandCenter() {
  const { data, error, isPending } = useApi<Overview>('/api/overview');
  const { feed } = useLive();
  const k = data?.kpis;
  const chg = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);
  const trend = useMemo(() => data?.trend ?? [], [data]);
  const holidays = trend.filter((d) => d.holiday && d.holiday !== 'Year-End');
  const growthLeader = data?.branches.slice().sort((a, b) => b.growth - a.growth)[0];

  return (
    <Page>
      <LiveHero />

      {error ? (
        <Failed error={error} />
      ) : (
        <>
          <section className="rise grid gap-6 rounded-xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5" style={{ animationDelay: '80ms' }}>
            {isPending || !k ? (
              <div className="col-span-full"><Loading h={64} /></div>
            ) : (
              <>
                <Kpi label={t('Revenue · last 30 days')} value={money(k.rev)} delta={chg(k.rev, k.rev_prev)} hint={t('fees + net interest income')} />
                <Kpi label={t('New accounts')} value={num(k.accts)} delta={chg(k.accts, k.accts_prev)} hint={t('vs prior 30 days')} />
                <Kpi label={t('Transactions')} value={num(k.txns)} delta={chg(k.txns, k.txns_prev)} hint={t('all products')} />
                <Kpi label={t('Withdrawals at risk')} value={money(data.cash.at_risk)} hint={t('{n} ATMs out of cash', { n: num(data.cash.cash_out) })} />
                <Kpi label={t('Cash in ATMs')} value={money(data.cash.cash)} hint={t('{n} ATMs holding idle cash', { n: num(data.cash.idle) })} />
              </>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Panel
              title={t('Daily revenue vs last year')}
              subtitle={data ? t('120 days to {d} · dashed line = same day last year', { d: shortDate(data.asOf) }) : t('Loading…')}
              delay={120}
            >
              {isPending ? (
                <Loading />
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis tickFormatter={(v) => `₺${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={56} />
                      <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                      {holidays.map((h) => (
                        <ReferenceLine key={h.d} x={h.d} stroke="var(--chart-4)" strokeDasharray="2 3" label={{ value: t(h.holiday ?? ''), fill: 'var(--chart-4)', fontSize: 10, position: 'insideTopLeft' }} />
                      ))}
                      <Area type="monotone" dataKey="rev" name={t('Revenue')} stroke="var(--chart-1)" strokeWidth={2} fill="url(#revFill)" />
                      <Line type="monotone" dataKey="rev_ly" name={t('Last year')} stroke="var(--chart-axis)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel
              title={t('Branch constellation')}
              subtitle={growthLeader ? t('Size = 30-day revenue · gold grew, coral shrank · {c} leads at {g}', { c: growthLeader.branch_name.replace('Snow Bank ', ''), g: pct(growthLeader.growth, 1, true) }) : t('Loading…')}
              delay={160}
            >
              {isPending ? <Loading /> : <BranchConstellation branches={data.branches} />}
            </Panel>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel
          title={t('Live branch & ATM alerts')}
          subtitle={t('From queue, vault, ATM-cash sensors and the fraud engine in the latest snapshot — click to see the ATM map')}
          delay={200}
        >
          {!feed ? (
            <Loading h={160} />
          ) : feed.alerts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('All branches nominal — no open alerts right now.')}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {feed.alerts.map((a) => {
                const Icon = a.alert.startsWith('Fraud') ? ShieldAlert : a.alert.startsWith('ATM') ? Banknote : a.alert.startsWith('Vault') ? Thermometer : a.alert.startsWith('Long') ? Users : AlertTriangle;
                const tone = a.alert.startsWith('Fraud') || a.alert.startsWith('Vault') ? 'text-risk bg-risk/10' : a.alert.startsWith('Long') ? 'text-warning bg-warning/10' : 'text-flow bg-flow/10';
                return (
                  <li key={`${a.branch_id}-${a.zone_id}`}>
                    <Link
                      href={`/twin?branch=${a.branch_id}`}
                      className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', tone)}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{t(a.alert)}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {a.branch_name.replace('Snow Bank ', '')} · {t(a.zone_name)} · {a.ts}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title={t('Channel mix · live 24h')} subtitle={t('Share of streamed volume')} delay={240}>
          {!feed ? (
            <Loading h={160} />
          ) : (
            <ChannelMix channels={feed.channels} />
          )}
        </Panel>
      </div>

      <p className="flex items-center gap-1.5 pb-4 text-xs text-muted-foreground">
        <Snowflake className="h-3.5 w-3.5" />{' '}
        {t('History from DEMO.BANKING.DAILY_BANKING (through {d}); live numbers from LIVE_TRANSACTIONS and LIVE_ZONE_SENSORS.', { d: data?.asOf ?? '…' })}
      </p>
    </Page>
  );
}

function ChannelMix({ channels }: { channels: { channel: string; revenue: number }[] }) {
  const total = channels.reduce((s, c) => s + c.revenue, 0) || 1;
  const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-3)'];
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full" role="img" aria-label="Volume share by channel">
        {channels.map((c, i) => (
          <div key={c.channel} style={{ width: `${(c.revenue / total) * 100}%`, background: colors[i % colors.length] }} />
        ))}
      </div>
      <ul className="mt-5 space-y-3">
        {channels.map((c, i) => (
          <li key={c.channel} className="flex items-center gap-3 text-sm">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colors[i % colors.length] }} />
            <span className="flex-1">{t(c.channel)}</span>
            <span className="tabular text-muted-foreground">{money(c.revenue)}</span>
            <span className="w-14 text-right font-semibold tabular">{pct(c.revenue / total, 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
