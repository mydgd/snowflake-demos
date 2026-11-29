'use client';

import { AnimatedNumber } from '@/components/animated-number';
import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Kpi, Loading, Page, Panel, dollars, money, num, pct, shortDate, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { type MapFlight, type MapRoute, RouteMap } from '@/components/maps/route-map';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AlertTriangle, Luggage, PlaneTakeoff, ScanLine, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Overview = {
  kpis: {
    rev: number; rev_prev: number; pax: number; pax_prev: number; lf: number; lf_prev: number; otp: number; otp_prev: number;
    profit: number; profit_prev: number; spill: number;
  };
  trend: { d: string; rev: number; pax: number; rev_ly: number | null; event_name: string | null }[];
  routes: MapRoute[];
  today: { flights: number; deps: number; delayed: number; conflicts: number; airborne: number; dep_pax: number; otp_today: number };
};

const SCAN_ICON: Record<string, typeof ScanLine> = { BOOKING: ScanLine, CHECKIN: PlaneTakeoff, SECURITY: ShieldCheck, BAG: Luggage, BOARDING: PlaneTakeoff };
const SCAN_LABEL: Record<string, string> = { BOOKING: 'Booking', CHECKIN: 'Check-in', SECURITY: 'Security', BAG: 'Bag drop', BOARDING: 'Boarding' };

function LiveHero({ today }: { today?: Overview['today'] }) {
  const { feed, live } = useLive();
  const tot = feed?.totals;
  const per = feed?.perMinute ?? [];
  return (
    <section className="rise relative overflow-hidden rounded-2xl bg-panel text-panel-foreground">
      <div className="bg-dotgrid pointer-events-none absolute inset-0 opacity-50" />
      <div className="relative grid gap-0 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-signal">
            <span className={cn('h-2 w-2 rounded-full bg-signal', live && 'pulse-dot')} />
            {t('Live at DXB hub · rolling 24h')}
          </div>
          <p className="mt-4 font-display text-6xl font-semibold leading-none tracking-tight tabular sm:text-7xl lg:text-8xl">
            {tot ? <AnimatedNumber value={Number(tot.revenue)} format={dollars} /> : '$—'}
          </p>
          <p className="mt-3 max-w-xl text-sm text-panel-foreground/70">
            {t('Ticket revenue from new bookings, with check-in, security, bag and boarding scans streaming from DXB — generated in Snowflake every 5 seconds while this screen is open')}
            {live ? '' : t(' (paused)')}.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { l: t('Bookings'), v: tot?.bookings },
              { l: t('Boarded pax'), v: tot?.boarded },
              { l: t('Bags scanned'), v: tot?.bags },
              { l: t('Security scans'), v: tot?.security },
            ].map((k) => (
              <div key={k.l}>
                <p className="text-[11px] uppercase tracking-wider text-panel-foreground/55">{k.l}</p>
                <p className="font-display text-2xl font-semibold tabular">{k.v != null ? <AnimatedNumber value={Number(k.v)} format={(n) => num(n)} /> : '—'}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 h-20">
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
                  <Area type="monotone" dataKey="revenue" name={t('Booking revenue / min ($)')} stroke="var(--signal)" fill="url(#liveFill)" strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <p className="pt-6 text-xs text-panel-foreground/50">{t('Waiting for the first minutes of stream…')}</p>
            )}
          </div>
        </div>
        <div className="min-w-0 border-t border-white/10 p-6 lg:border-l lg:border-t-0">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-panel-foreground/60">{t('Passenger journey stream')}</p>
            {today && (
              <p className="text-[11px] text-panel-foreground/60 tabular">
                {t('{n} flights today · {a} airborne', { n: today.flights, a: today.airborne })}
              </p>
            )}
          </div>
          <ul className="space-y-1.5">
            {(feed?.recent ?? []).slice(0, 11).map((r) => {
              const Icon = SCAN_ICON[r.scan_type] ?? ScanLine;
              return (
                <li key={r.scan_id} className="flash-in flex items-center gap-2 rounded-md px-1.5 py-1 text-xs">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-signal" />
                  <span className="w-14 shrink-0 tabular text-panel-foreground/50">{r.ts}</span>
                  <span className="w-14 shrink-0 font-semibold tabular">{r.flight_no}</span>
                  <span className="min-w-0 flex-1 truncate">{t(SCAN_LABEL[r.scan_type] ?? r.scan_type)} · {t(r.dest_city)} · {t('Gate')} {r.gate_id}</span>
                  <span className="shrink-0 tabular text-panel-foreground/80">{Number(r.revenue_usd) > 0 ? money(r.revenue_usd) : r.cabin_code}</span>
                </li>
              );
            })}
            {!feed && <li className="text-xs text-panel-foreground/50">{t('Connecting to the stream…')}</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function CommandCenter() {
  const router = useRouter();
  const { feed, tick } = useLive();
  const ov = useApi<Overview>('/api/overview');
  const fl = useApi<{ flights: MapFlight[] }>('/api/flights', { key: [Math.floor(tick / 6)] });
  const k = ov.data?.kpis;
  const delta = (a?: number, b?: number) => (a != null && b ? a / b - 1 : null);
  const today = ov.data?.today;

  return (
    <Page>
      <LiveHero today={today} />

      <Panel delay={60} bodyClassName="grid grid-cols-2 gap-6 md:grid-cols-3 xl:grid-cols-6">
        {ov.isLoading || !k ? (
          <div className="col-span-full"><Loading h={64} /></div>
        ) : (
          <>
            <Kpi label={t('Revenue · last 30 days')} value={money(k.rev)} delta={delta(k.rev, k.rev_prev)} hint={t('vs prior 30 days')} />
            <Kpi label={t('Passengers')} value={num(k.pax)} delta={delta(k.pax, k.pax_prev)} hint={t('vs prior 30 days')} />
            <Kpi label={t('Load factor')} value={pct(k.lf)} delta={delta(k.lf, k.lf_prev)} hint={t('seats filled')} />
            <Kpi label={t('On-time performance')} value={pct(k.otp)} delta={delta(k.otp, k.otp_prev)} hint={t('departures within 15 min')} />
            <Kpi label={t('Operating profit')} value={money(k.profit)} delta={delta(k.profit, k.profit_prev)} hint={t('{p} margin', { p: pct(k.profit / k.rev) })} />
            <Kpi label={t('Spilled demand')} value={num(k.spill)} hint={t('passengers turned away (sold out)')} />
          </>
        )}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.7fr_1fr]">
        <Panel
          delay={120}
          title={t('Route network · live')}
          subtitle={t('Great-circle routes from DXB, coloured by 30-day load factor; aircraft show flights airborne right now. Click a city to open the airport twin.')}
          bodyClassName="p-3"
        >
          {ov.error ? <Failed error={ov.error} /> : ov.data ? (
            <RouteMap routes={ov.data.routes} flights={fl.data?.flights ?? []} onSelect={() => router.push('/twin')} />
          ) : <Loading h={420} />}
        </Panel>

        <div className="space-y-6">
          <Panel delay={160} title={t('DXB hub right now')} subtitle={t("Today's flight board, gates and terminal sensors")}>
            {today ? (
              <div className="grid grid-cols-2 gap-4">
                <Kpi label={t('Flights today')} value={num(today.flights)} hint={t('{n} departures', { n: today.deps })} />
                <Kpi label={t('Delayed ≥ 15 min')} value={<span className={today.delayed > 10 ? 'text-risk' : ''}>{num(today.delayed)}</span>} hint={t('{p} on time', { p: `${today.otp_today}%` })} />
                <Kpi label={t('Gate conflicts')} value={<span className={today.conflicts ? 'text-risk' : 'text-success'}>{num(today.conflicts)}</span>} hint={<Link href="/ops" className="underline">{t('Resolve in Operations')}</Link>} />
                <Kpi label={t('Departing pax')} value={num(today.dep_pax)} hint={t('booked today')} />
              </div>
            ) : <Loading h={120} />}
          </Panel>

          <Panel delay={200} title={t('Live terminal alerts')} subtitle={t('Rule-based on DXB sensors in the last 10 minutes')}>
            <ul className="space-y-2">
              {(feed?.alerts ?? []).slice(0, 6).map((a) => (
                <li key={`${a.zone_id}-${a.alert}`} className="flash-in flex items-start gap-2 rounded-lg border border-risk/30 bg-risk/5 px-3 py-2 text-sm">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-risk" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t(a.zone_name)}</p>
                    <p className="text-xs text-muted-foreground">{t(a.alert.replace(/ - \d+ late departures$/, ' - late departures'))}{/\d+ late/.test(a.alert) ? ` (${a.alert.match(/(\d+) late/)?.[1]})` : ''}</p>
                  </div>
                  <span className="text-[11px] tabular text-muted-foreground">{a.ts}</span>
                </li>
              ))}
              {feed && !feed.alerts.length && <li className="text-sm text-muted-foreground">{t('All clear — no open alerts.')}</li>}
              {!feed && <Loading h={80} />}
            </ul>
            <Link href="/twin" className="mt-3 inline-block text-xs font-semibold text-primary underline">{t('Open the DXB digital twin →')}</Link>
          </Panel>
        </div>
      </div>

      <Panel delay={240} title={t('Daily passenger revenue vs last year')} subtitle={t('Last 120 days with Dubai events marked')}>
        {ov.data ? (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={ov.data.trend} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} width={56} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                {ov.data.trend
                  .filter((d, i, arr) => d.event_name && arr.findIndex((x) => x.event_name === d.event_name) === i)
                  .map((d) => (
                    <ReferenceLine key={d.d} x={d.d} stroke="var(--chart-4)" strokeDasharray="3 3" label={{ value: t(d.event_name ?? ''), fill: 'var(--chart-axis)', fontSize: 10, position: 'insideTopLeft' }} />
                  ))}
                <Line dataKey="rev_ly" name={t('Last year')} stroke="var(--chart-axis)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
                <Line dataKey="rev" name={t('Revenue ($)')} stroke="var(--chart-1)" dot={false} strokeWidth={2.2} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : <Loading h={280} />}
      </Panel>
    </Page>
  );
}
