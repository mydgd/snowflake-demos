'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Kpi, Loading, Page, Panel, num, money, pct, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useLive } from '@/components/live-provider';
import { cn } from '@/lib/utils';
import { Activity, AlertTriangle, Database, Gauge, Radio, Snowflake, Thermometer, Wrench } from 'lucide-react';
import Link from 'next/link';
import { MAP_H, MAP_W, NEIGHBOUR_PATHS, PROVINCE_BORDERS, TURKEY_PATH, projX, projY } from '@/lib/turkey-map';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type K = { oee: number; availability: number; performance: number; quality: number; good: number; scrap_rate: number; downtime_h: number; output_value: number; scrap_cost: number };
type Overview = {
  cur: K | null;
  prev: K | null;
  trend: { d: string; good: number | null; oee: number | null; good_ly: number | null; holiday: string | null }[];
  plants: { werks: string; plant_name: string; city: string; region: string; lat: number; lon: number; good: number; output_value: number; oee: number; critical: number; warning: number }[];
  health: { critical: number; warning: number; healthy: number; avg_health: number; pm_overdue: number };
  stock: { oos: number; low: number; at_risk: number; stock_value: number };
  asOf: string;
};

const intFmt = (n: number) => Math.round(n).toLocaleString();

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
            {t('Live across 4 plants · 48 machines · rolling 2h')}
          </div>
          <p className="mt-4 font-display text-6xl font-semibold leading-none tracking-tight tabular sm:text-7xl lg:text-8xl">
            {tot ? <AnimatedNumber value={Number(tot.parts)} format={intFmt} /> : '—'}
            <span className="ml-3 align-middle text-2xl font-medium text-panel-foreground/60 sm:text-3xl">{t('parts')}</span>
          </p>
          <p className="mt-3 max-w-xl text-sm text-panel-foreground/70">
            {t('Parts counted by IoT sensors on the shop floor — OPC-UA/MQTT telemetry landing in Snowflake every 5 seconds while this screen is open, joined live to SAP equipment master data')}
            {live ? '' : t(' (paused)')}.
          </p>
          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-white/10 pt-5 sm:grid-cols-4">
            {[
              [t('Machines running'), tot ? `${tot.running}/${tot.machines}` : '—'],
              [t('First-pass yield'), tot?.fpy != null ? pct(tot.fpy) : '—'],
              [t('Avg vibration'), tot?.avg_vib != null ? `${tot.avg_vib} mm/s` : '—'],
              [t('Open machine alerts'), tot ? num(tot.open_alerts) : '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-panel-foreground/60">{k}</dt>
                <dd className="mt-1 font-display text-xl font-semibold tabular sm:text-2xl">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 h-28" aria-label="Parts per minute, last 30 minutes">
            {per.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={per} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="liveFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#ffa31a" stopOpacity={0.55} />
                      <stop offset="100%" stopColor="#ffa31a" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="minute" tick={{ fill: 'rgba(238,241,246,.5)', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={40} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area type="monotone" dataKey="parts" name={t('Parts / min')} stroke="#ffa31a" strokeWidth={2} fill="url(#liveFill)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-10 text-center text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
        </div>
        <div className="min-w-0 border-t border-white/10 p-5 sm:p-6 lg:border-l lg:border-t-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-panel-foreground/60">
            <Radio className="h-3.5 w-3.5" /> {t('IoT telemetry stream')}
          </p>
          <ul className="mt-3 space-y-1" aria-live="polite">
            {(feed?.recent ?? []).slice(0, 11).map((r) => (
              <li key={r.device_id + r.ts} className="flash-in flex items-center gap-3 rounded-md px-2 py-1.5 text-sm">
                <span className="w-24 shrink-0 truncate font-mono text-[11px] text-panel-foreground/50">{r.device_id}</span>
                <span className="min-w-0 flex-1 truncate">
                  <span className={cn(r.alert ? 'text-risk' : 'text-panel-foreground/90')}>{r.equipment}</span>
                  <span className="text-panel-foreground/50"> · {r.temp}°C</span>
                </span>
                <span className={cn('shrink-0 font-semibold tabular', r.vib > 7.1 ? 'text-risk' : r.vib > 4.5 ? 'text-warning' : 'text-signal')}>{r.vib} mm/s</span>
              </li>
            ))}
            {!feed && <li className="text-sm text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function PlantMap({ plants }: { plants: Overview['plants'] }) {
  const [hover, setHover] = useState<Overview['plants'][number] | null>(null);
  const max = Math.max(...plants.map((p) => p.good), 1);
  const color = (p: Overview['plants'][number]) => (p.critical > 0 ? 'var(--chart-3)' : p.warning > 0 ? 'var(--chart-4)' : 'var(--chart-2)');
  // Bubbles start at the true location and are pushed apart (Bursa and Kocaeli are close together).
  const pts = useMemo(() => {
    const q = plants.map((p) => ({ p, ox: projX(p.lon), oy: projY(p.lat), x: projX(p.lon), y: projY(p.lat), r: 16 + Math.sqrt(p.good / max) * 18 }));
    for (let it = 0; it < 120; it++)
      for (let i = 0; i < q.length; i++)
        for (let j = i + 1; j < q.length; j++) {
          const dx = q[j].x - q[i].x || 0.01, dy = q[j].y - q[i].y || 0.01;
          const d = Math.hypot(dx, dy), min = q[i].r + q[j].r + 6;
          if (d < min) { const k = (min - d) / 2 / d; q[i].x -= dx * k; q[i].y -= dy * k; q[j].x += dx * k; q[j].y += dy * k; }
        }
    return q;
  }, [plants, max]);
  const byCode = new Map(pts.map((q) => [q.p.werks, q]));
  // Inter-plant material flow: semi-finished parts from machining / stamping plants into final assembly (Ankara, Bursa)
  const flows: [string, string][] = [['3000', '1000'], ['2000', '1000'], ['2000', '4000'], ['3000', '4000']];
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="h-auto w-full rounded-lg" role="img" aria-label="Map of Türkiye with Snow Factory plants sized by 30-day output and colored by machine risk">
        <defs>
          <marker id="flowArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0L10,5L0,10z" fill="var(--chart-1)" />
          </marker>
        </defs>
        <rect width={MAP_W} height={MAP_H} fill="var(--secondary)" opacity={0.35} />
        {NEIGHBOUR_PATHS.map((n) => (
          <path key={n.name} d={n.d} fill="var(--card)" stroke="var(--chart-grid)" strokeWidth={0.8} />
        ))}
        <path d={TURKEY_PATH} fill="var(--secondary)" />
        <path d={PROVINCE_BORDERS} fill="none" stroke="var(--chart-axis)" strokeOpacity={0.35} strokeWidth={0.7} strokeLinejoin="round" />
        <path d={TURKEY_PATH} fill="none" stroke="var(--chart-1)" strokeOpacity={0.55} strokeWidth={1.3} strokeLinejoin="round" />
        {flows.map(([a, b]) => {
          const s1 = byCode.get(a), s2 = byCode.get(b);
          if (!s1 || !s2) return null;
          const mx = (s1.x + s2.x) / 2, my = (s1.y + s2.y) / 2 - Math.hypot(s2.x - s1.x, s2.y - s1.y) * 0.25;
          const ang = Math.atan2(s2.y - my, s2.x - mx);
          const ex = s2.x - Math.cos(ang) * (s2.r + 4), ey = s2.y - Math.sin(ang) * (s2.r + 4);
          return (
            <path key={a + b} d={`M${s1.x},${s1.y} Q${mx},${my} ${ex},${ey}`} fill="none" stroke="var(--chart-1)" strokeOpacity={0.55} strokeWidth={1.6}
              strokeDasharray="5 5" markerEnd="url(#flowArrow)" className="flow-dash" />
          );
        })}
        {pts.map(({ p, ox, oy, x, y, r }) => (
          <Link key={p.werks} href={`/twin?plant=${p.werks}`} aria-label={`${p.city}: ${num(p.good)}, OEE ${pct(p.oee)}`}>
            <g onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p)} className="cursor-pointer">
              {(Math.abs(x - ox) > 2 || Math.abs(y - oy) > 2) && <line x1={ox} y1={oy} x2={x} y2={y} stroke={color(p)} strokeOpacity={0.6} strokeWidth={1} />}
              <circle cx={ox} cy={oy} r={2.5} fill={color(p)} />
              <circle cx={x} cy={y} r={r + 8} fill={color(p)} opacity={0.15} className={p.critical > 0 ? 'pulse-dot' : ''} />
              <circle cx={x} cy={y} r={r} fill={color(p)} opacity={0.92} stroke="var(--card)" strokeWidth={2} />
              <text x={x} y={y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0b0e14" style={{ pointerEvents: 'none' }}>{pct(p.oee, 0)}</text>
            </g>
          </Link>
        ))}
        {pts.map(({ p, x, y, r }) => (
          <text key={`l-${p.werks}`} x={x} y={y + r + 16} textAnchor="middle" fontSize="13" fontWeight={600} fill="var(--foreground)" fillOpacity={0.85}
            stroke="var(--card)" strokeWidth={3.5} style={{ paintOrder: 'stroke', pointerEvents: 'none' }}>
            {p.city} · {p.werks}
          </text>
        ))}
      </svg>
      {hover && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
          <p className="font-semibold">{hover.plant_name} · {t('SAP plant')} {hover.werks}</p>
          <p className="text-muted-foreground">{t(hover.region)}</p>
          <p className="mt-1 tabular">{t('Good output')}: {num(hover.good)} · OEE {pct(hover.oee)}</p>
          <p className="tabular">{t('Machines at risk')}: {hover.critical + hover.warning}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">{t("Click to open the plant's digital twin")}</p>
        </div>
      )}
    </div>
  );
}

export function CommandCenter() {
  const { data, error, isPending } = useApi<Overview>('/api/overview');
  const { feed } = useLive();
  const c = data?.cur;
  const p = data?.prev;
  const chg = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);
  const trend = data?.trend ?? [];
  const holidays = trend.filter((d) => d.holiday);

  return (
    <Page>
      <LiveHero />

      {error ? (
        <Failed error={error} />
      ) : (
        <>
          <section className="rise grid gap-6 rounded-xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5" style={{ animationDelay: '80ms' }}>
            {isPending || !c || !p ? (
              <div className="col-span-full"><Loading h={64} /></div>
            ) : (
              <>
                <Kpi label={t('OEE · last 30 days')} value={pct(c.oee)} delta={chg(c.oee, p.oee)} hint={t('A {a} · P {p} · Q {q}', { a: pct(c.availability, 0), p: pct(c.performance, 0), q: pct(c.quality, 0) })} />
                <Kpi label={t('Good output')} value={num(c.good)} delta={chg(c.good, p.good)} hint={t('vs prior 30 days · SAP AFRU')} />
                <Kpi label={t('Scrap rate')} value={pct(c.scrap_rate, 2)} delta={chg(c.scrap_rate, p.scrap_rate)} inverse hint={t('{v} scrap cost', { v: money(c.scrap_cost) })} />
                <Kpi label={t('Unplanned downtime')} value={`${num(c.downtime_h)} h`} delta={chg(c.downtime_h, p.downtime_h)} inverse hint={t('all lines')} />
                <Kpi label={t('Machines at risk')} value={`${data.health.critical + data.health.warning}`} hint={t('{c} critical · {o} PM overdue (IoT + SAP PM)', { c: data.health.critical, o: data.health.pm_overdue })} />
              </>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Panel
              title={t('Daily good output vs last year')}
              subtitle={data ? t('120 days to {d} · dashed = same day last year · gaps are Sundays and holidays', { d: shortDate(data.asOf) }) : t('Loading…')}
              delay={120}
            >
              {isPending ? (
                <Loading />
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="goodFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis tickFormatter={(v) => formatTick(v)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={48} />
                      <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                      {holidays.map((h) => (
                        <ReferenceLine key={h.d} x={h.d} stroke="var(--chart-4)" strokeDasharray="2 3" label={{ value: t(h.holiday ?? ''), fill: 'var(--chart-4)', fontSize: 10, position: 'insideTopLeft' }} />
                      ))}
                      <Area type="monotone" dataKey="good" name={t('Good output')} stroke="var(--chart-1)" strokeWidth={2} fill="url(#goodFill)" connectNulls={false} />
                      <Line type="monotone" dataKey="good_ly" name={t('Last year')} stroke="var(--chart-axis)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title={t('Plant network')} subtitle={t('Size = 30-day output · label = OEE · coral = critical machine, amber = warning · dashed arrows = inter-plant part flows')} delay={160}>
              {isPending ? <Loading /> : <PlantMap plants={data.plants} />}
            </Panel>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title={t('Live shop-floor alerts')} subtitle={t('From IoT machine sensors and stock levels in the latest snapshot — click to open the plant twin')} delay={200}>
          {!feed ? (
            <Loading h={160} />
          ) : feed.alerts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('All plants nominal — no open alerts right now.')}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {feed.alerts.map((a) => {
                const Icon = a.alert.startsWith('Overheat') ? Thermometer : a.alert.startsWith('Vibration') ? Activity : a.alert.startsWith('Line stop') ? Gauge : AlertTriangle;
                const tone = a.alert.startsWith('Line stop') || a.alert.startsWith('Overheat') ? 'text-risk bg-risk/10' : a.alert.startsWith('Vibration') ? 'text-warning bg-warning/10' : 'text-flow bg-flow/10';
                return (
                  <li key={`${a.werks}-${a.zone_id}`}>
                    <Link href={`/twin?plant=${a.werks}`} className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', tone)}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{t(a.alert)}</span>
                        <span className="block truncate text-xs text-muted-foreground">{a.city} · {t(a.zone_name)} · {a.ts}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title={t('One platform: SAP + non-SAP')} subtitle={t('Where the numbers on this screen come from')} delay={240}>
          <ul className="space-y-3 text-sm">
            {[
              [Database, t('SAP ERP (PP, QM, PM, MM)'), 'AFRU · AFKO · QALS · AUFK · EQUI · MARA · MARD · MSEG', 'text-primary bg-primary/10'],
              [Radio, t('IoT edge gateways (OPC-UA / MQTT)'), t('Raw JSON telemetry in a VARIANT column, mapped to SAP EQUNR'), 'text-flow bg-flow/10'],
              [Wrench, t('Harmonised views'), 'V_MACHINE_HEALTH · V_LINE_OEE_DAILY · V_QUALITY_VS_IOT', 'text-warning bg-warning/10'],
              [Snowflake, t('AI on top'), t('ML forecast · MFG_SV semantic view · CoWork agent'), 'text-chart-5 bg-chart-5/10'],
            ].map(([Icon, title, sub, tone]) => {
              const I = Icon as typeof Database;
              return (
                <li key={String(title)} className="flex items-start gap-3">
                  <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', String(tone))}><I className="h-4 w-4" /></span>
                  <span className="min-w-0">
                    <span className="block font-medium">{String(title)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{String(sub)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {data?.stock && (
            <p className="mt-4 rounded-lg border p-3 text-xs text-muted-foreground">
              {t('Raw material: {o} out of stock, {l} low · {v} production value at risk', { o: data.stock.oos, l: data.stock.low, v: money(data.stock.at_risk) })}
            </p>
          )}
        </Panel>
      </div>

      <p className="flex items-center gap-1.5 pb-4 text-xs text-muted-foreground">
        <Snowflake className="h-3.5 w-3.5" />{' '}
        {t('History from DEMO.MANUFACTURING.SAP_AFRU (through {d}); live numbers from LIVE_MACHINE_TELEMETRY, LIVE_QUALITY_CHECKS and LIVE_ZONE_STATUS.', { d: data?.asOf ?? '…' })}
      </p>
    </Page>
  );
}
