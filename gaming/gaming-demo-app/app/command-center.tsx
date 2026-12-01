'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Kpi, Loading, Page, Panel, dollars, money, num, pct, shortDate, titleColor, useApi } from '@/components/kit';
import { useLive, type LiveEvent, type ServerSnap } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { COUNTRY_PATHS, MAP_H, MAP_W, project } from '@/lib/world-map';
import { cn } from '@/lib/utils';
import { AlertTriangle, Bug, CreditCard, Gamepad2, Server, Smartphone, Zap } from 'lucide-react';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type K = { dau: number; revenue: number; arpdau: number; installs: number; payer_rate: number; session_min: number; ad_share: number };
type Overview = {
  cur: K | null;
  prev: K | null;
  daily: { d: string; dau: number; revenue: number; iap: number; ad: number; installs: number; event: string | null; holiday: string | null }[];
  titles: { id: number; title: string; genre: string; dau: number; revenue: number; arpdau: number; growth: number | null }[];
  countries: { code: string; name: string; region: string; lat: number; lon: number; revenue: number; dau: number; growth: number | null }[];
  platforms: { platform: string; revenue: number; dau: number }[];
  retention: { d1: number; d7: number } | null;
  asOf: string | null;
};

const chg = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);

export const EVENT_STYLE: Record<string, { icon: typeof Zap; cls: string; label: string }> = {
  session_start: { icon: Gamepad2, cls: 'text-flow', label: 'Session start' },
  session_end: { icon: Gamepad2, cls: 'text-muted-foreground', label: 'Session end' },
  level_complete: { icon: Zap, cls: 'text-success', label: 'Level complete' },
  level_fail: { icon: Zap, cls: 'text-warning', label: 'Level fail' },
  ad_impression: { icon: Smartphone, cls: 'text-chart-5', label: 'Ad impression' },
  purchase: { icon: CreditCard, cls: 'text-signal', label: 'Purchase' },
  app_crash: { icon: Bug, cls: 'text-risk', label: 'App crash' },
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
        <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: titleColor(e.title) }} />
        {e.title} · {e.device} · {e.country}
      </span>
      <span className="w-16 shrink-0 text-right font-mono tabular text-panel-foreground/60">{e.fps} fps</span>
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
      <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl" />
      <div className="absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-signal/15 blur-3xl" />
      <div className="relative grid gap-6 p-6 lg:grid-cols-[1.1fr_1fr] lg:p-8">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            <span className={cn('h-2 w-2 rounded-full', live ? 'bg-signal pulse-dot' : 'bg-muted-foreground')} />
            {t('Live from player devices · rolling 24h')}{!live && t(' (paused)')}
          </div>
          <div>
            <p className="text-sm text-panel-foreground/70">{t('In-app purchase revenue streamed from iOS and Android devices — generated in Snowflake every 5 seconds while this screen is open')}</p>
            <p className="mt-2 font-display text-5xl font-semibold tracking-tight tabular sm:text-7xl">
              <AnimatedNumber value={tot?.revenue ?? 0} format={(n) => dollars(n)} />
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              [t('Device events'), num(tot?.events)],
              [t('Players active · 5 min'), num(tot?.active_5m)],
              [t('Purchases'), num(tot?.purchases)],
              [t('Crashes'), num(tot?.crashes)],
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
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} formatter={(v) => [num(Number(v)), t('Events / min')]} />
                  <Bar dataKey="events" fill="var(--primary)" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="crashes" fill="var(--risk)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-10 text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
          <p className="text-[11px] text-panel-foreground/50">{t('Events / min')} · <span className="text-risk">{t('crashes')}</span> · {t('avg {f} fps · {l} ms latency', { f: tot?.avg_fps ?? '—', l: tot?.avg_latency ?? '—' })}</p>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-3">
          <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-panel-foreground/60">{t('Device event stream')}</p>
          <ul className="space-y-0.5">
            {feed?.recent?.length ? feed.recent.map((e) => <EventRow key={e.event_id} e={e} />) : <li className="px-2 py-6 text-xs text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function ServerGrid({ servers }: { servers: ServerSnap[] }) {
  const color = (u: number) => (u >= 90 ? 'var(--risk)' : u >= 75 ? 'var(--warning)' : 'var(--success)');
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {servers.map((s) => (
        <div key={s.cluster_id} className={cn('rounded-lg border p-2.5', s.alert && 'border-risk/60 bg-risk/5')}>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-semibold">{t(s.region)}</span>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: titleColor(s.title) }} title={s.title} />
          </div>
          <p className="truncate text-[11px] text-muted-foreground">{s.title}</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, s.util)}%`, background: color(s.util) }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] tabular">
            <span>{num(s.ccu)} CCU</span>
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
    <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="h-auto w-full overflow-hidden rounded-lg bg-secondary/40" role="img" aria-label={t('Revenue by country, sized by 30-day revenue and colored by growth')}>
      <g strokeLinejoin="round">
        {COUNTRY_PATHS.map((c) => {
          const m = c.code ? byCode.get(c.code) : undefined;
          return (
            <path
              key={c.id}
              d={c.d}
              fill={m ? growthColor(m.growth) : 'var(--muted)'}
              fillOpacity={m ? 0.35 : 1}
              stroke={m ? growthColor(m.growth) : 'var(--border)'}
              strokeWidth={m ? 0.9 : 0.5}
            >
              {m && <title>{m.name}</title>}
            </path>
          );
        })}
      </g>
      {countries.map((c) => {
        const [x, y] = project(c.lon, c.lat);
        const r = 8 + 22 * Math.sqrt(c.revenue / max);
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
  const alerts = (feed?.servers ?? []).filter((s) => s.alert);
  const c = data?.cur, p = data?.prev;
  const platTotal = (data?.platforms ?? []).reduce((s, x) => s + x.revenue, 0) || 1;

  return (
    <Page>
      <Hero
        eyebrow={t('Snow Studios · Live Ops Command Center')}
        title={t('What is happening in our games right now?')}
        lede={t('Four mobile titles, six markets, iOS and Android — device telemetry, monetization and server health in one place on Snowflake.')}
      />
      <LiveHero />

      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={120} /> : (
        <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6" delay={60}>
          <Kpi label={t('Avg DAU · 30 days')} value={num(c?.dau)} delta={chg(c?.dau, p?.dau)} hint={t('vs prior 30 days')} />
          <Kpi label={t('Revenue · 30 days')} value={money(c?.revenue)} delta={chg(c?.revenue, p?.revenue)} hint={t('{p} from ads', { p: pct(c?.ad_share) })} />
          <Kpi label="ARPDAU" value={money(c?.arpdau, 2)} delta={chg(c?.arpdau, p?.arpdau)} hint={t('revenue per daily active user')} />
          <Kpi label={t('Installs · 30 days')} value={num(c?.installs)} delta={chg(c?.installs, p?.installs)} hint={t('paid + organic')} />
          <Kpi label={t('Payer rate')} value={pct(c?.payer_rate, 2)} delta={chg(c?.payer_rate, p?.payer_rate)} hint={t('share of DAU who paid')} />
          <Kpi label={t('D1 / D7 retention')} value={`${pct(data.retention?.d1, 0)} / ${pct(data.retention?.d7, 0)}`} hint={t('recent install cohorts')} />
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('DAU and revenue · last 120 days')} subtitle={t('Dashed lines mark live-ops events — season launches, Double XP weekends, tournaments')} delay={100}>
          {data ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.daily} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                  <YAxis yAxisId="r" orientation="right" tick={CHART_THEME.tick} tickFormatter={(v) => `$${formatTick(v)}`} axisLine={false} tickLine={false} width={48} />
                  <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} labelFormatter={(l, pl) => { const r = pl?.[0]?.payload; return `${shortDate(String(l))}${r?.event ? ` · ${t(r.event)}` : ''}${r?.holiday ? ` · ${t(r.holiday)}` : ''}`; }} formatter={(v, n) => [n === 'dau' ? num(Number(v)) : money(Number(v)), n === 'dau' ? 'DAU' : n === 'iap' ? t('IAP revenue') : t('Ad revenue')]} />
                  {data.daily.filter((d, i, a) => d.event && a[i - 1]?.event !== d.event).map((d) => <ReferenceLine key={d.d} yAxisId="l" x={d.d} stroke="var(--signal)" strokeDasharray="3 3" strokeOpacity={0.7} />)}
                  <Bar yAxisId="r" dataKey="iap" stackId="r" fill="var(--chart-1)" fillOpacity={0.55} />
                  <Bar yAxisId="r" dataKey="ad" stackId="r" fill="var(--chart-2)" fillOpacity={0.55} radius={[2, 2, 0, 0]} />
                  <Line yAxisId="l" dataKey="dau" stroke="var(--foreground)" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={288} />}
        </Panel>

        <Panel title={t('Live alerts')} subtitle={t('Rule-based on the latest server snapshot')} delay={140} action={<AlertTriangle className="h-4 w-4 text-risk" />}>
          {alerts.length ? (
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a.cluster_id} className="flash-in rounded-lg border border-risk/40 bg-risk/5 p-3 text-sm">
                  <p className="font-semibold text-risk">{t(a.alert ?? '')}</p>
                  <p className="text-xs text-muted-foreground">{a.title} · {t(a.region)} · {a.util}% {t('capacity')} · p95 {a.latency} ms · {t('crash')} {a.crash}% · {t('pay err')} {a.payerr}%</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t('All clusters healthy right now.')}</p>}
          <Link href="/liveops" className="mt-4 inline-block text-xs font-semibold text-primary hover:underline">{t('Open Live Ops →')}</Link>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('Game server clusters')} subtitle={t('Concurrent users vs capacity per region and title — refreshed every 5 s')} delay={160} action={<Server className="h-4 w-4 text-muted-foreground" />}>
          {feed?.servers?.length ? <ServerGrid servers={feed.servers} /> : <Loading h={220} />}
        </Panel>
        <Panel title={t('Markets')} subtitle={t('30-day revenue by country · color = growth vs prior 30 days')} delay={180}>
          {data ? <WorldMap countries={data.countries} /> : <Loading h={260} />}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('Portfolio')} subtitle={t('Last 30 days by title')} delay={200}>
          {data ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {data.titles.map((x) => (
                <div key={x.id} className="rounded-xl border p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-2 font-display font-semibold">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: titleColor(x.title) }} />
                      <span className="truncate">{x.title}</span>
                    </p>
                    <span className="shrink-0 text-xs text-muted-foreground">{t(x.genre)}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{t('Revenue')}</p>
                      <p className="font-display text-xl font-semibold tabular">{money(x.revenue)}</p>
                      <Delta value={x.growth} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">DAU</p>
                      <p className="font-display text-xl font-semibold tabular">{num(x.dau)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">ARPDAU</p>
                      <p className="font-display text-xl font-semibold tabular">{money(x.arpdau, 2)}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : <Loading h={220} />}
        </Panel>
        <Panel title={t('Platform mix')} subtitle={t('Share of 30-day revenue')} delay={220}>
          {data ? (
            <div className="space-y-4">
              <div className="flex h-4 overflow-hidden rounded-full">
                {data.platforms.map((x, i) => <div key={x.platform} style={{ width: `${(100 * x.revenue) / platTotal}%`, background: i ? 'var(--chart-2)' : 'var(--chart-1)' }} />)}
              </div>
              {data.platforms.map((x, i) => (
                <div key={x.platform} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: i ? 'var(--chart-2)' : 'var(--chart-1)' }} />{x.platform}</span>
                  <span className="tabular">{money(x.revenue)} · {pct(x.revenue / platTotal, 0)} · {num(x.dau)} DAU</span>
                </div>
              ))}
            </div>
          ) : <Loading h={120} />}
        </Panel>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('History from DEMO.MOBILE_GAMING.DAILY_KPIS (through {d}); live numbers from LIVE_GAME_EVENTS and LIVE_SERVER_METRICS.', { d: data?.asOf ?? '…' })}
      </p>
    </Page>
  );
}
