'use client';

import { CHART_COLORS, CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { CABIN_NAME, Failed, Hero, Loading, Page, Panel, Segmented, Select, cabinOptions, dayNames, money, monthNames, num, pct, regionOptions, useApi } from '@/components/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Net = {
  monthly: { yr: number; mon: number; rev: number; pax: number; lf: number }[];
  regions: { region: string; rev: number; profit: number; margin: number; lf: number; spill: number }[];
  cabins: { cabin_code: string; rev: number; pax: number; avg_fare: number; lf: number }[];
  events: { event_name: string; demand_ratio: number; lift: number; delay: number }[];
  heat: { dow: number; hr: number; pax: number; wait: number }[];
  routes: { route_code: string; dest_city: string; region: string; aircraft_type: string; rev: number; pax: number; lf: number; spill: number; yield_c: number; otp: number; margin: number }[];
  fleet: { aircraft_type: string; routes: number; pax: number; lf: number; otp: number; delay: number; margin: number }[];
};

const AIRCRAFT: Record<string, string> = { A380: 'Airbus A380-800', B77W: 'Boeing 777-300ER', B789: 'Boeing 787-9', A359: 'Airbus A350-900', B38M: 'Boeing 737 MAX 8' };

export function NetworkView() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [cabin, setCabin] = useUrlParam('cabin', 'ALL');
  const [days, setDays] = useUrlParam('days', '90');
  const q = useApi<Net>(`/api/network?region=${encodeURIComponent(region)}&cabin=${cabin}&days=${days}`);
  const d = q.data;

  const years = d ? [...new Set(d.monthly.map((m) => m.yr))].sort() : [];
  const yoy = monthNames().map((m, i) => {
    const row: Record<string, string | number | null> = { m };
    for (const y of years) row[String(y)] = d?.monthly.find((x) => x.yr === y && x.mon === i + 1)?.rev ?? null;
    return row;
  });
  const maxHeat = Math.max(1, ...(d?.heat ?? []).map((h) => Number(h.pax)));

  return (
    <Page>
      <Hero
        eyebrow={t('Network & revenue')}
        title={t('How is the Falcon network performing?')}
        lede={t('Passengers, revenue, load factor and spill by region, cabin, route and aircraft — with Ramadan, Eid and trade-show effects from the Dubai calendar.')}
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
            <Select label={t('Cabin')} value={cabin} onChange={setCabin} options={cabinOptions()} />
            <Segmented label={t('Period')} value={days} onChange={setDays} options={[{ value: '30', label: t('30d') }, { value: '90', label: t('90d') }, { value: '365', label: t('1y') }]} />
          </>
        }
      />
      {q.error && <Failed error={q.error} />}

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel title={t('Monthly revenue, year over year')} subtitle={t('All history, filtered by region and cabin')}>
          {d ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={yoy} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="m" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                  <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} width={56} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {years.map((y, i) => (
                    <Line key={y} dataKey={String(y)} name={String(y)} stroke={CHART_COLORS[(years.length - 1 - i) % 5]} strokeWidth={i === years.length - 1 ? 2.6 : 1.5} dot={false} connectNulls={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={280} />}
        </Panel>

        <Panel title={t('Region mix and operating margin')} subtitle={t('Click a bar to filter')}>
          {d ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.regions.map((r) => ({ ...r, label: t(r.region) }))} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                  <XAxis type="number" tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="label" tick={CHART_THEME.tick} width={92} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="rev" name={t('Revenue ($)')} radius={[0, 4, 4, 0]} onClick={(e) => setRegion((e as unknown as { region: string }).region)}>
                    {d.regions.map((r) => (
                      <Cell key={r.region} cursor="pointer" fill={region === 'ALL' || region === r.region ? 'var(--chart-1)' : 'var(--chart-grid)'} />
                    ))}
                  </Bar>
                  <Bar dataKey="profit" name={t('Operating profit ($)')} fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={280} />}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title={t('Cabin mix')} subtitle={t('Revenue, average fare and load factor')}>
          {d ? (
            <div className="space-y-4">
              {d.cabins.map((c) => {
                const share = c.rev / Math.max(1, d.cabins.reduce((s, x) => s + x.rev, 0));
                return (
                  <button key={c.cabin_code} onClick={() => setCabin(cabin === c.cabin_code ? 'ALL' : c.cabin_code)} className={cn('w-full rounded-lg border p-3 text-left transition-colors hover:bg-secondary', cabin === c.cabin_code && 'border-primary')}>
                    <div className="flex items-baseline justify-between">
                      <span className="font-display font-semibold">{t(CABIN_NAME[c.cabin_code])}</span>
                      <span className="tabular text-sm">{money(c.rev)}</span>
                    </div>
                    <div className="mt-2 h-1.5 rounded bg-secondary"><div className="h-1.5 rounded bg-primary" style={{ width: `${share * 100}%` }} /></div>
                    <p className="mt-1.5 text-xs text-muted-foreground tabular">{t('{p} of revenue', { p: pct(share) })} · {t('avg fare')} {money(c.avg_fare)} · {t('LF')} {pct(c.lf)}</p>
                  </button>
                );
              })}
            </div>
          ) : <Loading h={240} />}
        </Panel>

        <Panel title={t('Dubai calendar effect')} subtitle={t('Demand vs seats during each event, compared with a normal day')}>
          {d ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.events.map((e) => ({ ...e, label: t(e.event_name) }))} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                  <XAxis type="number" tick={CHART_THEME.tick} tickFormatter={(v) => pct(v, 0)} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="label" tick={{ ...CHART_THEME.tick, fontSize: 11 }} width={130} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => pct(Number(v))} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="lift" name={t('Demand lift')} radius={[0, 4, 4, 0]}>
                    {d.events.map((e) => <Cell key={e.event_name} fill={e.lift >= 0 ? 'var(--chart-1)' : 'var(--chart-3)'} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={240} />}
        </Panel>

        <Panel title={t('DXB terminal rhythm')} subtitle={t('Average passengers by weekday and hour — the four DXB banks')}>
          {d ? (
            <div className="space-y-1">
              {dayNames().map((dn, i) => (
                <div key={dn} className="flex items-center gap-1">
                  <span className="w-8 text-[10px] text-muted-foreground">{dn}</span>
                  <div className="grid flex-1 grid-cols-24 gap-px" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                    {Array.from({ length: 24 }, (_, h) => {
                      const cell = d.heat.find((x) => x.dow === i + 1 && x.hr === h);
                      const v = cell ? Number(cell.pax) / maxHeat : 0;
                      return <div key={h} title={`${dn} ${h}:00 · ${num(cell?.pax)} ${t('pax')} · ${cell ? Number(cell.wait).toFixed(0) : '—'} ${t('min security wait')}`} className="h-5 rounded-[2px]" style={{ background: `color-mix(in oklab, var(--chart-1) ${Math.round(v * 100)}%, var(--secondary))` }} />;
                    })}
                  </div>
                </div>
              ))}
              <div className="flex justify-between pl-9 text-[10px] text-muted-foreground"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
            </div>
          ) : <Loading h={200} />}
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title={t('Top routes')} subtitle={t('Ranked by revenue for the selected period')} bodyClassName="p-0">
          {d ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">{t('Route')}</TableHead><TableHead>{t('Aircraft')}</TableHead>
                  <TableHead className="text-right">{t('Revenue')}</TableHead><TableHead className="text-right">{t('Pax')}</TableHead>
                  <TableHead className="text-right">{t('LF')}</TableHead><TableHead className="text-right">{t('Spill')}</TableHead>
                  <TableHead className="text-right">{t('Yield ¢/RPK')}</TableHead><TableHead className="pr-5 text-right">{t('Margin')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.routes.map((r) => (
                  <TableRow key={r.route_code}>
                    <TableCell className="pl-5"><span className="font-semibold">{r.route_code}</span> <span className="text-xs text-muted-foreground">{t(r.dest_city)}</span></TableCell>
                    <TableCell className="text-xs">{r.aircraft_type}</TableCell>
                    <TableCell className="text-right tabular">{money(r.rev)}</TableCell>
                    <TableCell className="text-right tabular">{num(r.pax)}</TableCell>
                    <TableCell className={cn('text-right tabular', r.lf >= 0.93 && 'font-semibold text-primary')}>{pct(r.lf)}</TableCell>
                    <TableCell className="text-right tabular">{num(r.spill)}</TableCell>
                    <TableCell className="text-right tabular">{Number(r.yield_c).toFixed(1)}</TableCell>
                    <TableCell className={cn('pr-5 text-right tabular', r.margin < 0 && 'text-risk')}>{pct(r.margin)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <div className="p-5"><Loading h={300} /></div>}
        </Panel>

        <Panel title={t('Fleet performance')} subtitle={t('Load factor, punctuality and margin by aircraft type')}>
          {d ? (
            <div className="space-y-3">
              {d.fleet.map((f) => (
                <div key={f.aircraft_type} className="rounded-lg border p-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-display font-semibold">{AIRCRAFT[f.aircraft_type] ?? f.aircraft_type}</span>
                    <span className="text-xs text-muted-foreground">{t('{n} routes', { n: f.routes })}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-xs tabular">
                    <div><p className="text-muted-foreground">{t('Pax')}</p><p className="font-semibold">{num(f.pax)}</p></div>
                    <div><p className="text-muted-foreground">{t('LF')}</p><p className="font-semibold">{pct(f.lf)}</p></div>
                    <div><p className="text-muted-foreground">{t('OTP')}</p><p className="font-semibold">{pct(f.otp)}</p></div>
                    <div><p className="text-muted-foreground">{t('Margin')}</p><p className={cn('font-semibold', f.margin < 0 && 'text-risk')}>{pct(f.margin)}</p></div>
                  </div>
                </div>
              ))}
            </div>
          ) : <Loading h={300} />}
        </Panel>
      </div>
    </Page>
  );
}
