'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Kpi, Loading, Page, Panel, dollars, lineColor, money, num, occColor, pct, shortDate, useApi } from '@/components/kit';
import { useLive, type LiveEvent } from '@/components/live-provider';
import { tr as t } from '@/lib/i18n';
import { MAP_H, MAP_W, TURKEY_PATH, project } from '@/lib/turkey-map';
import { cn } from '@/lib/utils';
import { Activity, AlertTriangle, Ambulance, ArrowRightLeft, BedDouble, DoorOpen, Siren } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart } from 'recharts';

type K = { admissions: number; ed_visits: number; discharges: number; occupancy: number; revenue: number; margin: number; ed_wait: number; los: number };
type Hospital = { id: number; name: string; city: string; region: string; tier: string; lat: number; lon: number; admissions: number; growth: number | null; occupancy: number; icu: number; beds: number };
type Overview = {
  cur: K | null;
  prev: K | null;
  daily: { d: string; admissions: number; ed: number; occupancy: number; holiday: string | null; flu: number }[];
  hospitals: Hospital[];
  lines: { line: string; admissions: number; revenue: number; margin: number; growth: number | null }[];
  asOf: string | null;
};

const chg = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);

export const EVENT_STYLE: Record<string, { icon: typeof Activity; cls: string; label: string }> = {
  'ED Arrival': { icon: Siren, cls: 'text-warning', label: 'ED arrival' },
  Admission: { icon: BedDouble, cls: 'text-primary', label: 'Admission' },
  Discharge: { icon: DoorOpen, cls: 'text-signal', label: 'Discharge' },
  Transfer: { icon: ArrowRightLeft, cls: 'text-chart-2', label: 'Transfer' },
};

function EventRow({ e }: { e: LiveEvent }) {
  const st = EVENT_STYLE[e.event] ?? EVENT_STYLE.Admission;
  const Icon = e.mode === 'Ambulance' ? Ambulance : st.icon;
  return (
    <li className="flash-in flex items-center gap-3 rounded-md px-2 py-1.5 text-xs">
      <span className="w-14 shrink-0 font-mono text-panel-foreground/50 tabular">{e.ts}</span>
      <Icon className={cn('h-3.5 w-3.5 shrink-0', st.cls)} />
      <span className={cn('w-24 shrink-0 font-semibold', st.cls)}>{t(st.label)}</span>
      <span className="min-w-0 flex-1 truncate text-panel-foreground/80">{e.hospital} · {t(e.dept)}{e.mode !== 'Internal' ? ` · ${t(e.mode)}` : ''}</span>
      {e.event === 'ED Arrival' ? (
        <span className={cn('w-12 shrink-0 rounded px-1 text-center font-mono text-[10px] font-semibold', e.acuity <= 2 ? 'bg-risk/25 text-risk' : 'bg-white/10 text-panel-foreground/70')}>ESI {e.acuity}</span>
      ) : <span className="w-12 shrink-0" />}
      <span className="w-16 shrink-0 text-right font-mono font-semibold tabular text-signal">{e.revenue ? money(e.revenue) : ''}</span>
    </li>
  );
}

function LiveHero() {
  const { feed, live } = useLive();
  const tot = feed?.totals;
  const beds = feed?.beds;
  const per = feed?.perMinute ?? [];
  const occ = beds ? beds.occupied / Math.max(1, beds.capacity) : null;
  return (
    <section className="rise relative overflow-hidden rounded-2xl bg-panel text-panel-foreground">
      <div className="bg-dotgrid absolute inset-0 opacity-60" />
      <div className="relative grid gap-6 p-6 lg:grid-cols-[1.1fr_1fr] lg:p-8">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-highlight">
            <span className={cn('h-2 w-2 rounded-full', live ? 'bg-signal pulse-dot' : 'bg-muted-foreground')} />
            {t('Live from 8 hospitals · rolling 24h')}{!live && t(' (paused)')}
          </div>
          <div>
            <p className="text-sm text-panel-foreground/70">{t('Patients in a bed right now across the Snow Health network — updated in Snowflake every 5 seconds while this screen is open')}</p>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-4">
              <p className="font-display text-5xl font-semibold tracking-tight tabular sm:text-7xl">
                <AnimatedNumber value={beds?.occupied ?? 0} format={(n) => num(Math.round(n))} />
              </p>
              <p className="font-display text-xl tabular text-panel-foreground/70">/ {num(beds?.capacity)} {t('beds')} · <span style={{ color: occColor(occ) }}>{pct(occ)}</span></p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              [t('ED arrivals'), num(tot?.arrivals)],
              [t('Admissions'), num(tot?.admissions)],
              [t('Discharges'), num(tot?.discharges)],
              [t('ICU occupancy'), pct(beds?.icu_occ)],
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
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                    formatter={(v, n) => [num(Number(v)), n === 'arrivals' ? t('ED arrivals') : n === 'admissions' ? t('Admissions') : t('Discharges')]} />
                  <Bar dataKey="arrivals" stackId="a" fill="var(--warning)" />
                  <Bar dataKey="admissions" stackId="a" fill="var(--primary)" />
                  <Bar dataKey="discharges" stackId="a" fill="var(--signal)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-10 text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
          <p className="text-[11px] text-panel-foreground/50">
            {t('Events / min')} · <span className="text-warning">{t('ED arrivals')}</span> · <span className="text-primary">{t('admissions')}</span> · <span className="text-signal">{t('discharges')}</span> ·{' '}
            {t('{a} ambulances · {c} critical (ESI 1–2) · {r} est. revenue', { a: num(tot?.ambulances), c: num(tot?.critical_arrivals), r: dollars(tot?.revenue ?? 0) })}
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-3">
          <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-panel-foreground/60">{t('Patient flow')}</p>
          <ul className="space-y-0.5">
            {feed?.recent?.length ? feed.recent.map((e) => <EventRow key={e.event_id} e={e} />) : <li className="px-2 py-6 text-xs text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

function HospitalMap({ hospitals }: { hospitals: Hospital[] }) {
  const router = useRouter();
  const max = Math.max(...hospitals.map((h) => h.admissions), 1);
  return (
    <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="h-auto w-full overflow-visible rounded-lg bg-secondary/40" role="img" aria-label={t('Hospitals sized by 30-day admissions and colored by current occupancy')}>
      <path d={TURKEY_PATH} fill="var(--muted)" stroke="var(--border)" strokeWidth={1.2} />
      {hospitals.map((h) => {
        const [x, y] = project(h.lon, h.lat);
        const r = 8 + 18 * Math.sqrt(h.admissions / max);
        const col = occColor(h.occupancy);
        const up = h.id === 2;
        return (
          <g key={h.id} className="cursor-pointer" onClick={() => router.push(`/twin?hospital=${h.id}`)}>
            <title>{t('{n} — open digital twin', { n: h.name })}</title>
            <circle cx={x} cy={y} r={r} fill={col} fillOpacity={0.22} stroke={col} strokeWidth={1.5} />
            <circle cx={x} cy={y} r={3.5} fill={col} />
            <text x={x} y={up ? y + r + 13 : y - r - 6} textAnchor="middle" className="fill-foreground text-[11px] font-semibold" style={{ paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3 }}>
              {h.city} · {pct(h.occupancy, 0)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function CommandCenter() {
  const { data, error, isPending } = useApi<Overview>('/api/overview');
  const { feed } = useLive();
  const alerts = feed?.alerts ?? [];
  const c = data?.cur, p = data?.prev;
  const lineMax = Math.max(...(data?.lines ?? []).map((x) => x.revenue), 1);

  return (
    <Page>
      <Hero
        eyebrow={t('Snow Health · Care Control Tower')}
        title={t('Where is the pressure right now, and what should we do?')}
        lede={t('Eight hospitals, twelve departments — patient flow, beds, emergency waits, staffing and supplies in one place on Snowflake. Synthetic data, no patient information.')}
      />
      <LiveHero />

      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={120} /> : (
        <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6" delay={60}>
          <Kpi label={t('Admissions · 30 days')} value={num(c?.admissions)} delta={chg(c?.admissions, p?.admissions)} hint={t('vs prior 30 days')} />
          <Kpi label={t('ED visits · 30 days')} value={num(c?.ed_visits)} delta={chg(c?.ed_visits, p?.ed_visits)} hint={t('emergency department')} />
          <Kpi label={t('Bed occupancy')} value={pct(c?.occupancy)} delta={chg(c?.occupancy, p?.occupancy)} inverse hint={t('30-day average')} />
          <Kpi label={t('Avg ED wait')} value={`${Math.round(c?.ed_wait ?? 0)} ${t('min')}`} delta={chg(c?.ed_wait, p?.ed_wait)} inverse hint={t('door to doctor')} />
          <Kpi label={t('Avg length of stay')} value={`${(c?.los ?? 0).toFixed(1)} ${t('days')}`} delta={chg(c?.los, p?.los)} inverse hint={t('inpatient')} />
          <Kpi label={t('Revenue · 30 days')} value={money(c?.revenue)} delta={chg(c?.revenue, p?.revenue)} hint={t('{m} margin', { m: money(c?.margin) })} />
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('Admissions and occupancy · last 120 days')} subtitle={t('Shaded area = flu-season index · dashed lines mark public holidays')} delay={100}>
          {data ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.daily} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                  <YAxis yAxisId="r" orientation="right" domain={[0.5, 1.05]} tick={CHART_THEME.tick} tickFormatter={(v) => pct(v, 0)} axisLine={false} tickLine={false} width={44} />
                  <YAxis yAxisId="f" hide domain={[0, 1.4]} />
                  <Tooltip contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                    labelFormatter={(l, pl) => { const r = pl?.[0]?.payload; return `${shortDate(String(l))}${r?.holiday ? ` · ${t(r.holiday)}` : ''}`; }}
                    formatter={(v, n) => [n === 'occupancy' ? pct(Number(v)) : n === 'flu' ? Number(v).toFixed(2) : num(Number(v)), n === 'occupancy' ? t('Occupancy') : n === 'flu' ? t('Flu index') : n === 'ed' ? t('ED visits') : t('Admissions')]} />
                  <Area yAxisId="f" dataKey="flu" fill="var(--chart-2)" fillOpacity={0.12} stroke="none" />
                  {data.daily.filter((d, i, a) => d.holiday && a[i - 1]?.holiday !== d.holiday).map((d) => <ReferenceLine key={d.d} yAxisId="l" x={d.d} stroke="var(--signal)" strokeDasharray="3 3" strokeOpacity={0.8} />)}
                  <Bar yAxisId="l" dataKey="admissions" fill="var(--chart-1)" fillOpacity={0.5} radius={[2, 2, 0, 0]} />
                  <Line yAxisId="r" dataKey="occupancy" stroke="var(--foreground)" strokeWidth={2} dot={false} />
                  <ReferenceLine yAxisId="r" y={0.9} stroke="var(--risk)" strokeDasharray="4 4" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={288} />}
        </Panel>

        <Panel title={t('Live alerts')} subtitle={t('Rule-based on the latest zone sensor snapshot')} delay={140} action={<AlertTriangle className="h-4 w-4 text-risk" />}>
          {alerts.length ? (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {alerts.map((a) => (
                <li key={`${a.hospital_id}-${a.zone_id}`}>
                  <Link href={`/twin?hospital=${a.hospital_id}`} className="flash-in block rounded-lg border border-risk/40 bg-risk/5 p-3 text-sm hover:bg-risk/10">
                    <p className="font-semibold text-risk">{t(a.alert)}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.hospital} · {t(a.zone)} · {a.fill != null ? t('supply fill {f}%', { f: Math.round(a.fill) }) : a.wait_min != null && a.wait_min >= 240 ? t('wait {w} min', { w: a.wait_min }) : t('{o}% occupied', { o: Math.round(a.occ) })}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t('No open alerts right now.')}</p>}
          <Link href="/operations" className="mt-4 inline-block text-xs font-semibold text-primary hover:underline">{t('Open Operations →')}</Link>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Panel className="lg:col-span-3" title={t('Hospital network')} subtitle={t('Size = 30-day admissions · color = current bed occupancy · click a hospital to open its digital twin')} delay={160}>
          {data ? <HospitalMap hospitals={data.hospitals} /> : <Loading h={260} />}
        </Panel>
        <Panel className="lg:col-span-2" title={t('Hospitals right now')} subtitle={t('Current occupancy, ICU and 30-day admissions growth')} delay={180}>
          {data ? (
            <ul className="space-y-2">
              {data.hospitals.map((h) => (
                <li key={h.id}>
                  <Link href={`/twin?hospital=${h.id}`} className="grid grid-cols-[7.5rem_1fr_3rem_3.5rem_3.5rem] items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-secondary/60">
                    <span className="truncate font-medium">{h.city}</span>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, 100 * h.occupancy)}%`, background: occColor(h.occupancy) }} /></div>
                    <span className="text-right font-semibold tabular" style={{ color: occColor(h.occupancy) }}>{pct(h.occupancy, 0)}</span>
                    <span className="text-right text-xs tabular text-muted-foreground" title={t('ICU occupancy')}>ICU {pct(h.icu, 0)}</span>
                    <span className="text-right"><Delta value={h.growth} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Loading h={260} />}
        </Panel>
      </div>

      <Panel title={t('Service lines')} subtitle={t('Last 30 days · revenue, operating margin and admissions growth vs prior 30 days')} delay={200}>
        {data ? (
          <ul className="space-y-2.5">
            {data.lines.map((x) => (
              <li key={x.line} className="grid grid-cols-[8rem_1fr_5rem_5rem_4rem_4rem] items-center gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2 truncate"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: lineColor(x.line) }} />{t(x.line)}</span>
                <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${(100 * x.revenue) / lineMax}%`, background: lineColor(x.line) }} /></div>
                <span className="text-right font-semibold tabular">{money(x.revenue)}</span>
                <span className="text-right text-xs tabular text-muted-foreground">{num(x.admissions)} {t('adm.')}</span>
                <span className="text-right text-xs tabular text-muted-foreground">{pct(x.margin, 0)}</span>
                <span className="text-right"><Delta value={x.growth} /></span>
              </li>
            ))}
          </ul>
        ) : <Loading h={160} />}
      </Panel>
      <p className="text-xs text-muted-foreground">
        {t('History from DEMO.HEALTHCARE.DAILY_ACTIVITY (through {d}); live numbers from LIVE_PATIENT_EVENTS, BED_STATE and LIVE_ZONE_SENSORS.', { d: data?.asOf ?? '…' })}
      </p>
    </Page>
  );
}
