'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { EuropeMap, MapLegend, type MapHub, type MapLane } from '@/components/europe-map';
import { Failed, Hero, Kpi, Loading, Page, Panel, STATUS_COLOR, euros, money, num, pct, shortDate, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AlertTriangle, Snowflake, Thermometer, Truck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type K = { parcels: number; revenue: number; margin: number; otp: number; cpp: number; co2: number };
type Overview = {
  cur: K | null;
  prev: K | null;
  daily: { d: string; parcels: number; parcels_ly: number | null; holiday: string | null }[];
  hubs: (MapHub & { hub_name: string; region: string; backlog_parcels: number; revenue_at_risk_eur: number })[];
  lanes: (MapLane & { extra_trucks_needed: number | null })[];
  services: { service_level: string; parcels: number; otp: number }[];
};

const delta = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);
const SCAN_COLOR: Record<string, string> = { Inbound: 'var(--chart-2)', Sorted: 'var(--chart-1)', Loaded: 'var(--chart-5)', Delivered: 'var(--success)', Exception: 'var(--risk)' };

function LiveHero() {
  const { feed, live } = useLive();
  const tot = feed?.totals;
  const per = feed?.perMinute ?? [];
  return (
    <section className="rise relative overflow-hidden rounded-2xl bg-panel text-panel-foreground">
      <div className="bg-dotgrid absolute inset-0 opacity-40" aria-hidden />
      <div className="relative grid gap-6 p-6 lg:grid-cols-[1.25fr_1fr] lg:p-8">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-signal">
            <span className={cn('h-2 w-2 rounded-full', live ? 'bg-signal pulse-dot' : 'bg-panel-foreground/40')} />
            {t('Live across 12 European hubs · rolling 24h')}
            {!live && t(' (paused)')}
          </p>
          <div className="mt-3 font-display text-5xl font-semibold tracking-tight tabular sm:text-6xl">
            {tot ? <AnimatedNumber value={tot.parcels} format={(n) => Math.round(n).toLocaleString()} /> : '—'}
            <span className="ml-3 text-lg font-medium text-panel-foreground/60">{t('parcels scanned')}</span>
          </div>
          <p className="mt-2 max-w-xl text-sm text-panel-foreground/70">
            {t('Parcel scans, truck GPS pings and hub sensors streaming from Rotterdam to Warsaw — generated in Snowflake every 5 seconds while this screen is open')}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              [t('Revenue'), tot ? euros(tot.revenue) : '—'],
              [t('Scan events'), tot ? num(tot.scans) : '—'],
              [t('Exceptions'), tot ? num(tot.exceptions) : '—'],
              [t('Trucks en route'), feed?.fleet ? `${feed.fleet.en_route}/${feed.fleet.trucks}` : '—'],
            ].map(([l, v]) => (
              <div key={l}>
                <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{l}</p>
                <p className="font-display text-xl font-semibold tabular">{v}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 h-20">
            {per.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={per} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="liveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--signal)" stopOpacity={0.5} />
                      <stop offset="100%" stopColor="var(--signal)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <Tooltip content={<ChartTooltip />} />
                  <XAxis dataKey="minute" hide />
                  <Area type="monotone" dataKey="parcels" name={t('Parcels / min')} stroke="var(--signal)" strokeWidth={2} fill="url(#liveFill)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-6 text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03]">
          <p className="border-b border-white/10 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-panel-foreground/60">{t('Scan stream')}</p>
          <ul className="divide-y divide-white/5 text-sm">
            {(feed?.recent ?? []).slice(0, 9).map((r) => (
              <li key={r.scan_id} className="flash-in flex items-center gap-3 px-4 py-1.5">
                <span className="w-16 shrink-0 font-mono text-[11px] text-panel-foreground/50">{r.ts}</span>
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: SCAN_COLOR[r.scan_type] ?? 'var(--chart-5)' }} />
                <span className="min-w-0 flex-1 truncate">
                  <b className="font-semibold">{r.lane_code}</b> · {t(r.scan_type)} · <span className="text-panel-foreground/60">{t(r.service_level)} · {t(r.segment)}</span>
                </span>
                <span className="shrink-0 tabular text-panel-foreground/80">{r.parcels}</span>
              </li>
            ))}
            {!feed && <li className="px-4 py-6 text-xs text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function alertIcon(a: string) {
  if (a.startsWith('Cold')) return <Thermometer className="h-4 w-4" />;
  if (a.startsWith('Sorter')) return <AlertTriangle className="h-4 w-4" />;
  if (a.startsWith('Late')) return <Snowflake className="h-4 w-4" />;
  return <Truck className="h-4 w-4" />;
}

export function ControlTower() {
  const { data, error, isPending } = useApi<Overview>('/api/overview');
  const { feed } = useLive();
  const router = useRouter();
  const openTwin = useCallback((id: number) => router.push(`/twin?hub=${id}`), [router]);
  const c = data?.cur ?? undefined;
  const p = data?.prev ?? undefined;
  const events = (data?.daily ?? []).filter((d) => d.holiday && !['Christmas Peak', 'Summer Slowdown'].includes(d.holiday));
  const atRisk = (data?.hubs ?? []).filter((h) => ['Overloaded', 'Critical'].includes(h.capacity_status));

  return (
    <Page>
      <Hero
        eyebrow={t('Snow Logistics · European road network')}
        title={t('What is moving right now — and where will it jam?')}
        lede={t('One live view of 12 hubs, 40 lanes and 260 trucks across 9 countries, with the ML forecast and CoWork one click away.')}
      />
      <LiveHero />

      {error ? (
        <Failed error={error} />
      ) : (
        <>
          <Panel delay={60} bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
            {isPending || !c ? (
              <div className="col-span-full"><Loading h={56} /></div>
            ) : (
              <>
                <Kpi label={t('Parcels · last 30 days')} value={num(c.parcels)} delta={delta(c.parcels, p?.parcels)} hint={t('vs prior 30 days')} />
                <Kpi label={t('Revenue')} value={money(c.revenue)} delta={delta(c.revenue, p?.revenue)} />
                <Kpi label={t('Margin')} value={money(c.margin)} hint={t('{p} of revenue', { p: pct(c.margin / c.revenue) })} />
                <Kpi label={t('On-time delivery')} value={pct(c.otp)} delta={p ? c.otp - p.otp : null} />
                <Kpi label={t('Cost per parcel')} value={`€${c.cpp.toFixed(2)}`} delta={delta(c.cpp, p?.cpp)} inverse />
                <Kpi label={t('CO₂ emissions')} value={`${num(c.co2 / 1000)} t`} delta={delta(c.co2, p?.co2)} inverse />
              </>
            )}
          </Panel>

          <div className="space-y-6">
            <Panel
              delay={120}
              title={t('European network · live')}
              subtitle={t('Road basemap · hub size = volume, colour = capacity status · lanes coloured by on-time % · click a hub to open its digital twin')}
            >
              {data ? (
                <EuropeMap hubs={data.hubs} lanes={data.lanes} trucks={feed?.trucks} height={620} onHubClick={openTwin} />
              ) : (
                <Loading h={620} />
              )}
              <div className="mt-3"><MapLegend /></div>
            </Panel>

            <div className="grid gap-6 lg:grid-cols-2">
              <Panel delay={160} title={t('Live hub alerts')} subtitle={t('From the latest sensor snapshot')}>
                <ul className="space-y-2">
                  {(feed?.alerts ?? []).slice(0, 7).map((a) => (
                    <li key={`${a.hub_id}-${a.zone_id}`}>
                      <button
                        onClick={() => openTwin(a.hub_id)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-secondary',
                          a.alert.startsWith('Cold') || a.alert.startsWith('Sorter') ? 'border-risk/40' : 'border-warning/40',
                        )}
                      >
                        <span className={a.alert.startsWith('Cold') || a.alert.startsWith('Sorter') ? 'text-risk' : 'text-warning'}>{alertIcon(a.alert)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{t(a.alert)}</span>
                          <span className="block truncate text-xs text-muted-foreground">{a.city} · {t(a.zone_name)}</span>
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">{a.ts}</span>
                      </button>
                    </li>
                  ))}
                  {feed && !feed.alerts.length && <li className="text-sm text-muted-foreground">{t('All hubs nominal')}</li>}
                  {!feed && <Loading h={160} />}
                </ul>
              </Panel>
              <Panel delay={200} title={t('Hubs at risk tomorrow')} subtitle={t('Projected sort utilisation incl. backlog')}>
                <ul className="space-y-3">
                  {atRisk.map((h) => (
                    <li key={h.hub_id}>
                      <button onClick={() => openTwin(h.hub_id)} className="w-full text-left">
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="font-medium">{h.city} <span className="text-muted-foreground">· {h.hub_code}</span></span>
                          <span className="font-display font-semibold tabular" style={{ color: STATUS_COLOR[h.capacity_status] }}>{pct(h.projected_utilisation, 0)}</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-secondary">
                          <div className="h-full rounded-full" style={{ width: `${Math.min(100, h.projected_utilisation * 100)}%`, background: STATUS_COLOR[h.capacity_status] }} />
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {t(h.capacity_status)} · {t('backlog')} {num(h.backlog_parcels)} · {t('revenue at risk')} {money(h.revenue_at_risk_eur)}
                        </p>
                      </button>
                    </li>
                  ))}
                  {!data && <Loading h={140} />}
                </ul>
              </Panel>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <Panel delay={240} title={t('Daily parcels vs last year')} subtitle={t('Last 120 days · peak and holiday markers')}>
              {data ? (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={48} />
                      <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                      {events.map((e) => (
                        <ReferenceLine key={e.d} x={e.d} stroke="var(--chart-4)" strokeDasharray="3 3" label={{ value: t(e.holiday!), fill: 'var(--chart-axis)', fontSize: 10, position: 'insideTopLeft' }} />
                      ))}
                      <Line type="monotone" dataKey="parcels_ly" name={t('Last year')} stroke="var(--chart-5)" strokeWidth={1.2} dot={false} strokeDasharray="4 3" />
                      <Line type="monotone" dataKey="parcels" name={t('This year')} stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <Loading h={288} />
              )}
            </Panel>
            <Panel delay={280} title={t('Service levels')} subtitle={t('Parcel mix and on-time % · last 30 days')}>
              {data ? (
                <div className="space-y-4">
                  <div className="flex h-3 overflow-hidden rounded-full">
                    {data.services.map((s, i) => (
                      <div key={s.service_level} style={{ width: `${(s.parcels / data.services.reduce((a, b) => a + b.parcels, 0)) * 100}%`, background: `var(--chart-${i + 1})` }} />
                    ))}
                  </div>
                  <ul className="space-y-2.5">
                    {data.services.map((s, i) => (
                      <li key={s.service_level} className="flex items-center gap-3 text-sm">
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: `var(--chart-${i + 1})` }} />
                        <span className="flex-1 font-medium">{t(s.service_level)}</span>
                        <span className="tabular text-muted-foreground">{num(s.parcels)}</span>
                        <span className={cn('w-16 text-right font-semibold tabular', s.otp < 0.92 ? 'text-risk' : 'text-success')}>{pct(s.otp)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="border-t pt-3">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">{t('Live scan mix · 24h')}</p>
                    <div className="flex flex-wrap gap-2">
                      {(feed?.scanTypes ?? []).map((s) => (
                        <span key={s.scan_type} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs">
                          <span className="h-2 w-2 rounded-full" style={{ background: SCAN_COLOR[s.scan_type] }} />
                          {t(s.scan_type)} <b className="tabular">{num(s.parcels)}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <Loading h={220} />
              )}
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
