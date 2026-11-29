'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Kpi, Loading, Page, Panel, dollars, money, num, pct, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useLive } from '@/components/live-provider';
import { cn } from '@/lib/utils';
import { AlertTriangle, Snowflake, Thermometer, Users } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Overview = {
  kpis: { rev: number; rev_prev: number; gm: number; gm_prev: number; units: number; units_prev: number };
  trend: { d: string; rev: number; rev_ly: number | null; holiday: string | null }[];
  stores: { store_id: number; city: string; state: string; region: string; store_format: string; lat: number; lon: number; rev: number; growth: number }[];
  stock: { oos: number; low: number; overstock: number; total: number; at_risk: number; inv_value: number };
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
            {t('Live across 20 stores · rolling 24h')}
          </div>
          <p className="mt-4 font-display text-6xl font-semibold leading-none tracking-tight tabular sm:text-7xl lg:text-8xl">
            {tot ? <AnimatedNumber value={Number(tot.revenue)} format={dollars} /> : '$—'}
          </p>
          <p className="mt-3 max-w-xl text-sm text-panel-foreground/70">
            {t('Point-of-sale revenue streaming in from stores, web and mobile — generated in Snowflake every 5 seconds while this screen is open')}
            {live ? '' : t(' (paused)')}.
          </p>
          <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-white/10 pt-5">
            {[
              [t('Transactions'), tot ? num(tot.txns) : '—'],
              [t('Avg basket'), tot ? money(tot.avg_basket) : '—'],
              [t('Units'), tot ? num(tot.units) : '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-panel-foreground/60">{k}</dt>
                <dd className="mt-1 font-display text-xl font-semibold tabular sm:text-2xl">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 h-28" aria-label="Revenue per minute, last 30 minutes">
            {per.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={per} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="liveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#c6f432" stopOpacity={0.55} />
                      <stop offset="100%" stopColor="#c6f432" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="minute" tick={{ fill: 'rgba(238,241,246,.5)', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={40} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="revenue" name={t('Revenue / min ($)')} stroke="#c6f432" strokeWidth={2} fill="url(#liveFill)" isAnimationActive={false} />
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
              <li key={r.txn_id} className="flash-in flex items-center gap-3 rounded-md px-2 py-1.5 text-sm">
                <span className="w-16 shrink-0 font-mono text-[11px] text-panel-foreground/50">{r.ts}</span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-panel-foreground/90">{r.product_name}</span>
                  <span className="text-panel-foreground/50"> · {r.city} · {t(r.channel)}</span>
                </span>
                <span className="shrink-0 font-semibold tabular text-signal">{money(r.revenue)}</span>
              </li>
            ))}
            {!feed && <li className="text-sm text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function StoreConstellation({ stores }: { stores: Overview['stores'] }) {
  const [hover, setHover] = useState<Overview['stores'][number] | null>(null);
  const W = 640;
  const H = 340;
  const x = (lon: number) => ((lon + 126) / 60) * W;
  const y = (lat: number) => H - ((lat - 23.5) / 27) * H;
  const max = Math.max(...stores.map((s) => s.rev), 1);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Map of stores sized by 30-day revenue and colored by growth">
        <defs>
          <pattern id="mapgrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M20 0H0V20" fill="none" stroke="var(--chart-grid)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="url(#mapgrid)" rx="12" />
        {stores.map((s) => {
          const r = 6 + Math.sqrt(s.rev / max) * 16;
          const up = s.growth >= 0;
          return (
            <Link key={s.store_id} href={`/twin?store=${s.store_id}`} aria-label={`${s.city}: ${money(s.rev)}, ${pct(s.growth, 1, true)}`}>
              <g onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s)} className="cursor-pointer">
                <circle cx={x(s.lon)} cy={y(s.lat)} r={r + 6} fill={up ? 'var(--chart-1)' : 'var(--chart-3)'} opacity={0.12} />
                <circle cx={x(s.lon)} cy={y(s.lat)} r={r} fill={up ? 'var(--chart-1)' : 'var(--chart-3)'} opacity={0.85} stroke="var(--card)" strokeWidth={2} />
                <text x={x(s.lon)} y={y(s.lat) + r + 13} textAnchor="middle" fontSize="11" fill="var(--chart-axis)">
                  {s.city}
                </text>
              </g>
            </Link>
          );
        })}
      </svg>
      {hover && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
          <p className="font-semibold">Snow Mart {hover.city}, {hover.state}</p>
          <p className="text-muted-foreground">{t(hover.store_format)} · {t(hover.region)}</p>
          <p className="mt-1 tabular">
            {money(hover.rev)} <Delta value={hover.growth} />
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">{t("Click to open the store's digital twin")}</p>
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
  const holidays = trend.filter((d) => d.holiday && d.holiday !== 'Back to School');
  const growthLeader = data?.stores.slice().sort((a, b) => b.growth - a.growth)[0];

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
                <Kpi label={t('Revenue · last 30 days')} value={money(k.rev)} delta={chg(k.rev, k.rev_prev)} hint={t('vs prior 30 days')} />
                <Kpi label={t('Gross margin')} value={money(k.gm)} delta={chg(k.gm, k.gm_prev)} hint={t('{p} of revenue', { p: pct(k.gm / k.rev) })} />
                <Kpi label={t('Units sold')} value={num(k.units)} delta={chg(k.units, k.units_prev)} hint={t('all channels')} />
                <Kpi label={t('Revenue at risk')} value={money(data.stock.at_risk)} hint={t('{n} SKU-store pairs out of stock', { n: num(data.stock.oos) })} />
                <Kpi label={t('Inventory on hand')} value={money(data.stock.inv_value)} hint={t('{n} overstocked positions', { n: num(data.stock.overstock) })} />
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
                      <YAxis tickFormatter={(v) => `$${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={56} />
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
              title={t('Store constellation')}
              subtitle={growthLeader ? t('Size = 30-day revenue · lime grew, coral shrank · {c} leads at {g}', { c: growthLeader.city, g: pct(growthLeader.growth, 1, true) }) : t('Loading…')}
              delay={160}
            >
              {isPending ? <Loading /> : <StoreConstellation stores={data.stores} />}
            </Panel>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel
          title={t('Live store-floor alerts')}
          subtitle={t('From shelf, cooler and queue sensors in the latest snapshot — click to open the store twin')}
          delay={200}
        >
          {!feed ? (
            <Loading h={160} />
          ) : feed.alerts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('All stores nominal — no open alerts right now.')}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {feed.alerts.map((a) => {
                const Icon = a.alert.startsWith('Cooler') ? Thermometer : a.alert.startsWith('Long') ? Users : AlertTriangle;
                const tone = a.alert.startsWith('Cooler') ? 'text-risk bg-risk/10' : a.alert.startsWith('Long') ? 'text-warning bg-warning/10' : 'text-flow bg-flow/10';
                return (
                  <li key={`${a.store_id}-${a.zone_id}`}>
                    <Link
                      href={`/twin?store=${a.store_id}`}
                      className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', tone)}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{t(a.alert)}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {a.city} · {t(a.zone_name)} · {a.ts}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title={t('Channel mix · live 24h')} subtitle={t('Share of streamed revenue')} delay={240}>
          {!feed ? (
            <Loading h={160} />
          ) : (
            <ChannelMix channels={feed.channels} />
          )}
        </Panel>
      </div>

      <p className="flex items-center gap-1.5 pb-4 text-xs text-muted-foreground">
        <Snowflake className="h-3.5 w-3.5" />{' '}
        {t('History from DEMO.RETAIL.DAILY_SALES (through {d}); live numbers from LIVE_TRANSACTIONS and LIVE_ZONE_SENSORS.', { d: data?.asOf ?? '…' })}
      </p>
    </Page>
  );
}

function ChannelMix({ channels }: { channels: { channel: string; revenue: number }[] }) {
  const total = channels.reduce((s, c) => s + c.revenue, 0) || 1;
  const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-3)'];
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full" role="img" aria-label="Revenue share by channel">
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
