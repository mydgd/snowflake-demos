'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Kpi, Loading, Page, Panel, categoryColor, dollars, money, num, pct, platformColor, shortDate, useApi } from '@/components/kit';
import { useLive, type LiveEvent, type ServiceSnap } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { COUNTRY_PATHS, MAP_H, MAP_W, project } from '@/lib/world-map';
import { cn } from '@/lib/utils';
import { AlertTriangle, CreditCard, Eye, LogIn, LogOut, Search, Server, ShoppingBag, ShoppingCart, Zap } from 'lucide-react';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type K = { dau: number; revenue: number; orders: number; conversion: number; aov: number; signups: number; buyer_rate: number; sessions: number };
type Overview = {
  cur: K | null;
  prev: K | null;
  daily: { d: string; dau: number; revenue: number; orders: number; conversion: number; campaign: string | null; holiday: string | null }[];
  platforms: { platform: string; revenue: number; orders: number; dau: number; conversion: number; growth: number | null }[];
  countries: { code: string; name: string; region: string; lat: number; lon: number; revenue: number; orders: number; growth: number | null }[];
  categories: { category: string; revenue: number; orders: number; margin: number; growth: number | null }[];
  retention: { d1: number; d7: number } | null;
  asOf: string | null;
};

const chg = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);

/** Clickstream event styling, shared with the User Flows page. */
export const EVENT_STYLE: Record<string, { icon: typeof Zap; cls: string; label: string }> = {
  session_start: { icon: LogIn, cls: 'text-flow', label: 'Session start' },
  search: { icon: Search, cls: 'text-chart-5', label: 'Search' },
  view_item: { icon: Eye, cls: 'text-foreground', label: 'View item' },
  add_to_cart: { icon: ShoppingCart, cls: 'text-warning', label: 'Add to cart' },
  begin_checkout: { icon: ShoppingBag, cls: 'text-chart-2', label: 'Begin checkout' },
  purchase: { icon: CreditCard, cls: 'text-signal', label: 'Purchase' },
  checkout_error: { icon: AlertTriangle, cls: 'text-risk', label: 'Checkout error' },
  session_end: { icon: LogOut, cls: 'text-muted-foreground', label: 'Session end' },
};

function EventRow({ e }: { e: LiveEvent }) {
  const st = EVENT_STYLE[e.event] ?? EVENT_STYLE.session_start;
  const Icon = st.icon;
  return (
    <li className="flash-in flex items-center gap-3 rounded-md px-2 py-1.5 text-xs">
      <span className="w-14 shrink-0 font-mono text-panel-foreground/50 tabular">{e.ts}</span>
      <Icon className={cn('h-3.5 w-3.5 shrink-0', st.cls)} />
      <span className={cn('w-28 shrink-0 font-semibold', st.cls)}>{t(st.label)}</span>
      <span className="min-w-0 flex-1 truncate text-panel-foreground/80">
        <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: platformColor(e.platform) }} />
        {e.platform} · {e.country}{e.category ? ` · ${t(e.category)}` : ''}
      </span>
      <span className="w-16 shrink-0 text-right font-mono tabular text-panel-foreground/60">{e.latency} ms</span>
      <span className="w-16 shrink-0 text-right font-mono font-semibold tabular text-signal">{e.revenue ? money(e.revenue) : ''}</span>
    </li>
  );
}

function LiveHero() {
  const { feed, live } = useLive();
  const tot = feed?.totals;
  const per = feed?.perMinute ?? [];
  return (
    <section className="rise relative overflow-hidden rounded-2xl bg-panel text-panel-foreground">
      <div className="bg-dotgrid absolute inset-0 opacity-60" />
      <div className="relative grid gap-6 p-6 lg:grid-cols-[1.1fr_1fr] lg:p-8">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-highlight">
            <span className={cn('h-2 w-2 rounded-full', live ? 'bg-signal pulse-dot' : 'bg-muted-foreground')} />
            {t('Live from the web shop and apps · rolling 24h')}{!live && t(' (paused)')}
          </div>
          <div>
            <p className="text-sm text-panel-foreground/70">{t('Order revenue streamed from Web, iOS and Android — generated in Snowflake every 5 seconds while this screen is open')}</p>
            <p className="mt-2 font-display text-5xl font-semibold tracking-tight tabular sm:text-7xl">
              <AnimatedNumber value={tot?.revenue ?? 0} format={(n) => dollars(n)} />
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              [t('Clickstream events'), num(tot?.events)],
              [t('Shoppers active · 5 min'), num(tot?.active_5m)],
              [t('Orders'), num(tot?.orders)],
              [t('Checkout errors'), num(tot?.errors)],
            ].map(([l, v]) => (
              <div key={l}>
                <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{l}</p>
                <p className="font-display text-2xl font-semibold tabular">{v}</p>
              </div>
            ))}
          </div>
          <div className="h-28">
            {per.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={per} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                  <XAxis dataKey="minute" hide />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} formatter={(v, n) => [num(Number(v)), n === 'errors' ? t('Checkout errors') : t('Events / min')]} />
                  <Bar dataKey="events" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="errors" fill="var(--risk)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-10 text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
          <p className="text-[11px] text-panel-foreground/50">{t('Events / min')} · <span className="text-risk">{t('checkout errors')}</span> · {t('{c} carts · {k} checkouts · avg {l} ms latency', { c: num(tot?.carts), k: num(tot?.checkouts), l: tot?.avg_latency ?? '—' })}</p>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-3">
          <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-panel-foreground/60">{t('Clickstream')}</p>
          <ul className="space-y-0.5">
            {feed?.recent?.length ? feed.recent.map((e) => <EventRow key={e.event_id} e={e} />) : <li className="px-2 py-6 text-xs text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function ServiceGrid({ services }: { services: ServiceSnap[] }) {
  const color = (u: number) => (u >= 90 ? 'var(--risk)' : u >= 75 ? 'var(--warning)' : 'var(--success)');
  const shown = services.filter((s) => ['Checkout', 'Payments', 'Cart', 'Search'].includes(s.service));
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {shown.map((s) => (
        <div key={s.service_id} className={cn('rounded-lg border p-2.5', s.alert && 'border-risk/60 bg-risk/5')}>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-semibold">{t(s.service)}</span>
            <span className="truncate text-[10px] text-muted-foreground">{t(s.region)}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, s.util)}%`, background: color(s.util) }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] tabular">
            <span>{num(s.rps)} rps</span>
            <span className="font-semibold" style={{ color: color(s.util) }}>{s.util}%</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function WorldMap({ countries }: { countries: Overview['countries'] }) {
  const max = Math.max(...countries.map((c) => c.revenue), 1);
  const growthColor = (g: number | null) => ((g ?? 0) >= 0.03 ? 'var(--success)' : (g ?? 0) <= -0.03 ? 'var(--risk)' : 'var(--chart-1)');
  const byCode = new Map(countries.map((c) => [c.code, c]));
  return (
    <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="h-auto w-full overflow-hidden rounded-lg bg-secondary/40" role="img" aria-label={t('Revenue by market, sized by 30-day revenue and colored by growth')}>
      <g strokeLinejoin="round">
        {COUNTRY_PATHS.map((c) => {
          const m = c.code ? byCode.get(c.code) : undefined;
          return (
            <path key={c.id} d={c.d} fill={m ? growthColor(m.growth) : 'var(--muted)'} fillOpacity={m ? 0.35 : 1}
              stroke={m ? growthColor(m.growth) : 'var(--border)'} strokeWidth={m ? 0.9 : 0.5}>
              {m && <title>{m.name}</title>}
            </path>
          );
        })}
      </g>
      {countries.map((c) => {
        const [x, y] = project(c.lon, c.lat);
        const r = 7 + 18 * Math.sqrt(c.revenue / max);
        const col = growthColor(c.growth);
        return (
          <g key={c.code}>
            <circle cx={x} cy={y} r={r} fill={col} fillOpacity={0.25} stroke={col} strokeWidth={1.5} />
            <circle cx={x} cy={y} r={3} fill={col} />
            <text x={x} y={y - r - 6} textAnchor="middle" className="fill-foreground text-[11px] font-semibold" style={{ paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3 }}>{c.code} · {money(c.revenue)}</text>
            <text x={x} y={y + r + 13} textAnchor="middle" className="fill-muted-foreground text-[10px]" style={{ paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3 }}>{pct(c.growth, 1, true)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function CommandCenter() {
  const { data, error, isPending } = useApi<Overview>('/api/overview');
  const { feed } = useLive();
  const alerts = (feed?.services ?? []).filter((s) => s.alert);
  const c = data?.cur, p = data?.prev;
  const platTotal = (data?.platforms ?? []).reduce((s, x) => s + x.revenue, 0) || 1;
  const catMax = Math.max(...(data?.categories ?? []).map((x) => x.revenue), 1);

  return (
    <Page>
      <Hero
        eyebrow={t('Snow Shop · Product Analytics Command Center')}
        title={t('What are shoppers doing right now?')}
        lede={t('One store on Web, iOS and Android across eight markets — clickstream, conversion, revenue and checkout health in one place on Snowflake.')}
      />
      <LiveHero />

      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={120} /> : (
        <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6" delay={60}>
          <Kpi label={t('Revenue · 30 days')} value={money(c?.revenue)} delta={chg(c?.revenue, p?.revenue)} hint={t('vs prior 30 days')} />
          <Kpi label={t('Orders · 30 days')} value={num(c?.orders)} delta={chg(c?.orders, p?.orders)} hint={t('{n} sessions', { n: num(c?.sessions) })} />
          <Kpi label={t('Conversion')} value={pct(c?.conversion, 2)} delta={chg(c?.conversion, p?.conversion)} hint={t('orders per session')} />
          <Kpi label="AOV" value={money(c?.aov, 2)} delta={chg(c?.aov, p?.aov)} hint={t('average order value')} />
          <Kpi label={t('Avg DAU · 30 days')} value={num(c?.dau)} delta={chg(c?.dau, p?.dau)} hint={t('{n} signups', { n: num(c?.signups) })} />
          <Kpi label={t('D1 / D7 retention')} value={`${pct(data.retention?.d1, 0)} / ${pct(data.retention?.d7, 0)}`} hint={t('recent signup cohorts')} />
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('Orders and revenue · last 120 days')} subtitle={t('Dashed lines mark shopping events — Black Friday, Cyber Monday, 11.11, seasonal sales')} delay={100}>
          {data ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.daily} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                  <YAxis yAxisId="r" orientation="right" tick={CHART_THEME.tick} tickFormatter={(v) => `$${formatTick(v)}`} axisLine={false} tickLine={false} width={48} />
                  <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                    labelFormatter={(l, pl) => { const r = pl?.[0]?.payload; return `${shortDate(String(l))}${r?.holiday ? ` · ${t(r.holiday)}` : ''}${r?.campaign ? ` · ${t(r.campaign)}` : ''}`; }}
                    formatter={(v, n) => [n === 'orders' ? num(Number(v)) : money(Number(v)), n === 'orders' ? t('Orders') : t('Revenue')]} />
                  {data.daily.filter((d, i, a) => d.holiday && a[i - 1]?.holiday !== d.holiday).map((d) => <ReferenceLine key={d.d} yAxisId="l" x={d.d} stroke="var(--signal)" strokeDasharray="3 3" strokeOpacity={0.8} />)}
                  <Bar yAxisId="r" dataKey="revenue" fill="var(--chart-1)" fillOpacity={0.5} radius={[2, 2, 0, 0]} />
                  <Line yAxisId="l" dataKey="orders" stroke="var(--foreground)" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={288} />}
        </Panel>

        <Panel title={t('Live alerts')} subtitle={t('Rule-based on the latest service snapshot')} delay={140} action={<AlertTriangle className="h-4 w-4 text-risk" />}>
          {alerts.length ? (
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a.service_id} className="flash-in rounded-lg border border-risk/40 bg-risk/5 p-3 text-sm">
                  <p className="font-semibold text-risk">{t(a.alert ?? '')}</p>
                  <p className="text-xs text-muted-foreground">{t(a.service)} · {t(a.region)} · {a.util}% {t('capacity')} · p95 {a.latency} ms · {t('errors')} {a.errors}%</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t('All services healthy right now.')}</p>}
          <Link href="/operations" className="mt-4 inline-block text-xs font-semibold text-primary hover:underline">{t('Open Operations →')}</Link>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('Checkout & search services')} subtitle={t('Requests per second vs capacity per region — refreshed every 5 s')} delay={160} action={<Server className="h-4 w-4 text-muted-foreground" />}>
          {feed?.services?.length ? <ServiceGrid services={feed.services} /> : <Loading h={220} />}
        </Panel>
        <Panel title={t('Markets')} subtitle={t('30-day revenue by country · color = growth vs prior 30 days')} delay={180}>
          {data ? <WorldMap countries={data.countries} /> : <Loading h={260} />}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('Categories')} subtitle={t('Last 30 days · revenue, gross margin and growth vs prior 30 days')} delay={200}>
          {data ? (
            <ul className="space-y-2.5">
              {data.categories.map((x) => (
                <li key={x.category} className="grid grid-cols-[9rem_1fr_5rem_4rem_4rem] items-center gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2 truncate"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: categoryColor(x.category) }} />{t(x.category)}</span>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${(100 * x.revenue) / catMax}%`, background: categoryColor(x.category) }} /></div>
                  <span className="text-right font-semibold tabular">{money(x.revenue)}</span>
                  <span className="text-right text-xs tabular text-muted-foreground">{pct(x.margin, 0)}</span>
                  <span className="text-right"><Delta value={x.growth} /></span>
                </li>
              ))}
            </ul>
          ) : <Loading h={220} />}
        </Panel>
        <Panel title={t('Platform mix')} subtitle={t('Share of 30-day revenue')} delay={220}>
          {data ? (
            <div className="space-y-4">
              <div className="flex h-4 overflow-hidden rounded-full">
                {data.platforms.map((x) => <div key={x.platform} style={{ width: `${(100 * x.revenue) / platTotal}%`, background: platformColor(x.platform) }} />)}
              </div>
              {data.platforms.map((x) => (
                <div key={x.platform} className="space-y-0.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: platformColor(x.platform) }} />{x.platform}</span>
                    <span className="tabular">{money(x.revenue)} · {pct(x.revenue / platTotal, 0)}</span>
                  </div>
                  <p className="text-right text-xs text-muted-foreground tabular">{t('{o} orders · {c} conversion · {d} DAU', { o: num(x.orders), c: pct(x.conversion, 2), d: num(x.dau) })}</p>
                </div>
              ))}
            </div>
          ) : <Loading h={120} />}
        </Panel>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('History from DEMO.PRODUCT_ANALYTICS.DAILY_KPIS (through {d}); live numbers from LIVE_SHOP_EVENTS and LIVE_SERVICE_METRICS.', { d: data?.asOf ?? '…' })}
      </p>
    </Page>
  );
}
