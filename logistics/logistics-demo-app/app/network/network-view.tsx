'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Segmented, Select, dayNames, money, monthNames, num, pct, regionOptions, segmentOptions, useApi } from '@/components/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Net = {
  monthly: { yr: number; mon: number; parcels: number; revenue: number }[];
  corridors: { corridor: string; parcels: number; otp: number; cpp: number; weather: number }[];
  segments: { segment: string; parcels: number; revenue: number; margin_pct: number }[];
  services: { service_level: string; parcels: number; otp: number; revenue: number }[];
  topLanes: { lane_code: string; corridor: string; origin_city: string; dest_city: string; km: number; parcels: number; revenue: number; margin_pct: number; otp: number; co2: number }[];
  hubs: { hub_code: string; city: string; country: string; parcels: number; revenue: number; otp: number; cpp: number }[];
  heat: { dow: number; hr: number; parcels: number }[];
};

export function NetworkView() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [segment, setSegment] = useUrlParam('segment', 'ALL');
  const [days, setDays] = useUrlParam('days', '90');
  const { data, error, isPending } = useApi<Net>(`/api/network?region=${encodeURIComponent(region)}&segment=${encodeURIComponent(segment)}&days=${days}`);

  const years = Array.from(new Set((data?.monthly ?? []).map((m) => m.yr))).sort();
  const yoy = monthNames().map((name, i) => {
    const row: Record<string, string | number | null> = { name };
    for (const y of years) row[String(y)] = data?.monthly.find((m) => m.yr === y && m.mon === i + 1)?.parcels ?? null;
    return row;
  });
  const heatMax = Math.max(1, ...(data?.heat ?? []).map((h) => h.parcels));
  const segTotal = (data?.segments ?? []).reduce((a, b) => a + b.parcels, 0);

  return (
    <Page>
      <Hero
        eyebrow={t('Network analytics')}
        title={t('Lanes, corridors and hubs')}
        lede={t('Where volume, margin and on-time performance come from — and which corridors suffer in winter.')}
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
            <Select label={t('Segment')} value={segment} onChange={setSegment} options={segmentOptions()} />
            <Segmented label={t('Period')} value={days} onChange={setDays} options={[{ value: '30', label: t('30d') }, { value: '90', label: t('90d') }, { value: '365', label: t('1y') }]} />
          </>
        }
      />
      {error ? (
        <Failed error={error} />
      ) : isPending || !data ? (
        <Loading h={600} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
            <Panel title={t('Monthly parcels, year over year')} subtitle={t('Black Friday and Christmas peaks, August slowdown')}>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={yoy} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="name" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={52} />
                    <Tooltip content={<ChartTooltip />} />
                    {years.map((y, i) => (
                      <Line key={y} type="monotone" dataKey={String(y)} name={String(y)} stroke={`var(--chart-${[5, 2, 1][i + 3 - years.length] ?? 1})`} strokeWidth={i === years.length - 1 ? 2.5 : 1.5} dot={false} connectNulls={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('On-time % by corridor')} subtitle={t('Alpine and Pyrenees lanes lose most to winter weather')}>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.corridors.map((c) => ({ ...c, name: t(c.corridor), otp_pct: +(c.otp * 100).toFixed(1) }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                    <XAxis type="number" domain={[85, 100]} tick={CHART_THEME.tick} axisLine={false} tickLine={false} unit="%" />
                    <YAxis type="category" dataKey="name" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={80} />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="otp_pct" name={t('On-time %')} radius={[0, 4, 4, 0]}>
                      {data.corridors.map((c) => <Cell key={c.corridor} fill={c.otp < 0.92 ? 'var(--risk)' : c.otp < 0.935 ? 'var(--chart-4)' : 'var(--chart-1)'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel title={t('Segment mix & margin')} subtitle={t('Click a segment to filter')}>
              <ul className="space-y-3">
                {data.segments.map((s, i) => (
                  <li key={s.segment}>
                    <button className="w-full text-left" onClick={() => setSegment(segment === s.segment ? 'ALL' : s.segment)}>
                      <div className="flex items-baseline justify-between text-sm">
                        <span className={cn('font-medium', segment === s.segment && 'text-primary')}>{t(s.segment)}</span>
                        <span className="tabular text-muted-foreground">{num(s.parcels)} · <b className="text-foreground">{pct(s.margin_pct)}</b> {t('margin')}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-secondary">
                        <div className="h-full rounded-full" style={{ width: `${(s.parcels / segTotal) * 100}%`, background: `var(--chart-${i + 1})` }} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title={t('Service levels')} subtitle={t('Revenue and on-time performance')}>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.services.map((s) => ({ ...s, name: t(s.service_level) }))}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="name" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={48} />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="revenue" name={t('Revenue (€)')} fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex justify-around text-xs text-muted-foreground">
                {data.services.map((s) => <span key={s.service_level}>{t(s.service_level)}: <b className={s.otp < 0.92 ? 'text-risk' : 'text-success'}>{pct(s.otp)}</b></span>)}
              </div>
            </Panel>
            <Panel title={t('Sorter load by weekday × hour')} subtitle={t('Average parcels sorted per hour · night sort peak')}>
              <div className="space-y-1">
                {dayNames().map((dn, di) => (
                  <div key={dn} className="flex items-center gap-1">
                    <span className="w-8 text-[10px] text-muted-foreground">{dn}</span>
                    <div className="grid flex-1 grid-cols-24 gap-px" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                      {Array.from({ length: 24 }).map((_, h) => {
                        const v = data.heat.find((x) => x.dow === di + 1 && x.hr === h)?.parcels ?? 0;
                        return <div key={h} title={`${dn} ${h}:00 · ${num(v)}`} className="h-4 rounded-[2px]" style={{ background: 'var(--chart-1)', opacity: 0.08 + 0.92 * (v / heatMax) }} />;
                      })}
                    </div>
                  </div>
                ))}
                <div className="flex justify-between pl-9 text-[10px] text-muted-foreground"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
              </div>
            </Panel>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Panel title={t('Top 10 lanes by revenue')} bodyClassName="p-0 pb-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">{t('Lane')}</TableHead>
                    <TableHead>{t('Corridor')}</TableHead>
                    <TableHead className="text-right">km</TableHead>
                    <TableHead className="text-right">{t('Parcels')}</TableHead>
                    <TableHead className="text-right">{t('Revenue')}</TableHead>
                    <TableHead className="text-right">{t('Margin')}</TableHead>
                    <TableHead className="pr-5 text-right">{t('On-time')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.topLanes.map((l) => (
                    <TableRow key={l.lane_code}>
                      <TableCell className="pl-5"><b>{l.lane_code}</b> <span className="text-xs text-muted-foreground">{l.origin_city} → {l.dest_city}</span></TableCell>
                      <TableCell>{t(l.corridor)}</TableCell>
                      <TableCell className="text-right tabular">{num(l.km)}</TableCell>
                      <TableCell className="text-right tabular">{num(l.parcels)}</TableCell>
                      <TableCell className="text-right tabular">{money(l.revenue)}</TableCell>
                      <TableCell className="text-right tabular">{pct(l.margin_pct)}</TableCell>
                      <TableCell className={cn('pr-5 text-right font-semibold tabular', l.otp < 0.92 ? 'text-risk' : 'text-success')}>{pct(l.otp)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
            <Panel title={t('Hub leaderboard')} subtitle={t('Outbound parcels, on-time % and cost per parcel')} bodyClassName="p-0 pb-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">{t('Hub')}</TableHead>
                    <TableHead className="text-right">{t('Parcels')}</TableHead>
                    <TableHead className="text-right">{t('On-time')}</TableHead>
                    <TableHead className="pr-5 text-right">€ / {t('parcel')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.hubs.map((h) => (
                    <TableRow key={h.hub_code}>
                      <TableCell className="pl-5"><b>{h.city}</b> <span className="text-xs text-muted-foreground">{h.country} · {h.hub_code}</span></TableCell>
                      <TableCell className="text-right tabular">{num(h.parcels)}</TableCell>
                      <TableCell className="text-right tabular">{pct(h.otp)}</TableCell>
                      <TableCell className="pr-5 text-right tabular">{h.cpp.toFixed(2)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
