'use client';

import { CHART_THEME, ChartTooltip } from '@/components/chart-utils';
import { EuropeMap, MapLegend } from '@/components/europe-map';
import { Failed, Hero, Kpi, Loading, Page, Panel, STATUS_COLOR, Segmented, money, num, pct, shortDate, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Truck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Hub = {
  hub_id: number; hub_code: string; hub_name: string; city: string; country: string; region: string; capacity_status: string;
  projected_utilisation: number; sort_capacity_daily: number; parcels_expected_tomorrow: number; backlog_parcels: number;
  dock_doors: number; docks_occupied: number; trucks_available: number; drivers_available: number; truck_gap: number; revenue_at_risk_eur: number;
};
type Plan = {
  lane_id: number; lane_code: string; corridor: string; region: string; distance_km: number; daily_parcels_recent: number; daily_parcels_fc: number;
  growth_pct: number; departures_required: number; departures_contracted: number; extra_trucks_needed: number; est_cost_eur: number; priority: string; booked: number;
};
type Ops = {
  hubs: Hub[];
  plan: Plan[];
  trend: { d: string; utilisation: number; backlog: number; late: number }[];
  bookings: { booking_id: string; created: string; lane_code: string; action_type: string; trucks: number; est_cost_eur: number; status: string }[];
};
type Overview = { hubs: Parameters<typeof EuropeMap>[0]['hubs']; lanes: Parameters<typeof EuropeMap>[0]['lanes'] };

const PRIO_CLS: Record<string, string> = { URGENT: 'bg-risk/15 text-risk', SOON: 'bg-warning/15 text-warning', OK: 'bg-success/15 text-success' };

export function OperationsView() {
  const { data, error, isPending } = useApi<Ops>('/api/operations');
  const { data: ov } = useApi<Overview>('/api/overview');
  const qc = useQueryClient();
  const router = useRouter();
  const [prio, setPrio] = useState<'ALL' | 'URGENT' | 'SOON' | 'OK'>('URGENT');
  const [sel, setSel] = useState<Set<number>>(new Set());

  const statusCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of data?.hubs ?? []) m.set(h.capacity_status, (m.get(h.capacity_status) ?? 0) + 1);
    return ['Overloaded', 'Critical', 'Watch', 'Healthy', 'Underused'].map((s) => ({ s, n: m.get(s) ?? 0 }));
  }, [data]);
  const plan = (data?.plan ?? []).filter((p) => prio === 'ALL' || p.priority === prio);
  const selectable = plan.filter((p) => !p.booked && p.extra_trucks_needed > 0);
  const totalTrucks = (data?.plan ?? []).reduce((a, p) => a + p.extra_trucks_needed, 0);
  const totalCost = (data?.plan ?? []).reduce((a, p) => a + p.est_cost_eur, 0);
  const risk = (data?.hubs ?? []).reduce((a, h) => a + h.revenue_at_risk_eur, 0);
  const backlog = (data?.hubs ?? []).reduce((a, h) => a + h.backlog_parcels, 0);

  const book = useMutation({
    mutationFn: async (lanes: number[]) => {
      const r = await fetch('/api/operations/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lanes }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Booking failed');
      return j as { bookings: { n: number; trucks: number; cost: number } };
    },
    onSuccess: () => {
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ['/api/operations'] });
    },
  });

  const toggle = (id: number) => setSel((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <Page>
      <Hero
        eyebrow={t('Operations')}
        title={t('Hub capacity & linehaul planning')}
        lede={t('Tomorrow’s sort load versus capacity at every hub, and the ML-driven plan of extra trucks to book before the Christmas peak.')}
      />
      {error ? (
        <Failed error={error} />
      ) : isPending || !data ? (
        <Loading h={600} />
      ) : (
        <>
          <Panel bodyClassName="grid grid-cols-2 gap-5 lg:grid-cols-5">
            <Kpi label={t('Hubs over 90% tomorrow')} value={`${data.hubs.filter((h) => h.projected_utilisation >= 0.9).length} / ${data.hubs.length}`} />
            <Kpi label={t('Sort backlog')} value={num(backlog)} hint={t('parcels waiting')} />
            <Kpi label={t('Revenue at risk')} value={money(risk)} hint={t('volume above sort capacity')} />
            <Kpi label={t('Extra trucks needed / day')} value={num(totalTrucks)} hint={t('next 14 days, ML forecast')} />
            <Kpi label={t('Est. subcontracting cost')} value={money(totalCost)} hint={t('per day, all lanes')} />
          </Panel>

          <div className="space-y-6">
            <Panel title={t('Where the pressure is')} subtitle={t('Dashed lanes need URGENT extra linehaul')}>
              {ov ? <EuropeMap hubs={ov.hubs} lanes={ov.lanes} height={600} onHubClick={(id) => router.push(`/twin?hub=${id}`)} /> : <Loading h={600} />}
              <div className="mt-3"><MapLegend /></div>
            </Panel>
            <Panel title={t('Hub capacity status')} subtitle={t('Projected utilisation = (expected parcels + backlog) / sort capacity')}>
              <div className="mb-4 flex h-3 overflow-hidden rounded-full">
                {statusCounts.filter((c) => c.n).map((c) => (
                  <div key={c.s} title={`${t(c.s)}: ${c.n}`} style={{ width: `${(c.n / data.hubs.length) * 100}%`, background: STATUS_COLOR[c.s] }} />
                ))}
              </div>
              <div className="mb-4 flex flex-wrap gap-3 text-xs">
                {statusCounts.map((c) => (
                  <span key={c.s} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLOR[c.s] }} />{t(c.s)} <b>{c.n}</b></span>
                ))}
              </div>
              <ul className="space-y-2.5">
                {data.hubs.map((h) => (
                  <li key={h.hub_id}>
                    <button onClick={() => router.push(`/twin?hub=${h.hub_id}`)} className="grid w-full grid-cols-[7rem_1fr_3.5rem] items-center gap-3 text-left text-sm">
                      <span className="truncate font-medium">{h.city} <span className="text-xs text-muted-foreground">{h.hub_code}</span></span>
                      <span className="relative h-2.5 overflow-hidden rounded-full bg-secondary">
                        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (h.projected_utilisation / 1.2) * 100)}%`, background: STATUS_COLOR[h.capacity_status] }} />
                        <span className="absolute inset-y-0 w-px bg-foreground/50" style={{ left: `${(1 / 1.2) * 100}%` }} title="100%" />
                      </span>
                      <span className="text-right font-semibold tabular" style={{ color: STATUS_COLOR[h.capacity_status] }}>{pct(h.projected_utilisation, 0)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-muted-foreground">{t('Line marks 100% of sort capacity. Click a hub to open its digital twin.')}</p>
            </Panel>
          </div>

          <Panel
            title={t('Linehaul plan · book extra trucks')}
            subtitle={t('Forecast daily parcels (next 14 working days) vs contracted departures · 900 parcels per trailer · quantities are re-read on the server')}
            action={<Segmented label={t('Priority')} value={prio} onChange={(v) => { setPrio(v); setSel(new Set()); }} options={[{ value: 'URGENT', label: t('URGENT') }, { value: 'SOON', label: t('SOON') }, { value: 'OK', label: t('OK') }, { value: 'ALL', label: t('All') }]} />}
            bodyClassName="p-0"
          >
            <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3">
              <Button size="sm" variant="outline" onClick={() => setSel(new Set(selectable.map((p) => p.lane_id)))} disabled={!selectable.length}>{t('Select all')}</Button>
              <Button size="sm" onClick={() => book.mutate(Array.from(sel))} disabled={!sel.size || book.isPending}>
                <Truck className="h-4 w-4" /> {book.isPending ? t('Booking…') : t('Book {n} lanes', { n: sel.size })}
              </Button>
              {book.isSuccess && (
                <span className="inline-flex items-center gap-1.5 text-sm text-success">
                  <CheckCircle2 className="h-4 w-4" /> {t('Booked in Snowflake · {n} bookings this week, {tr} trucks, {c}', { n: book.data.bookings.n, tr: book.data.bookings.trucks, c: money(book.data.bookings.cost) })}
                </span>
              )}
              {book.isError && <span className="text-sm text-risk">{(book.error as Error).message}</span>}
            </div>
            <div className="max-h-[440px] overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pl-5" />
                    <TableHead>{t('Lane')}</TableHead>
                    <TableHead>{t('Corridor')}</TableHead>
                    <TableHead className="text-right">{t('Recent / day')}</TableHead>
                    <TableHead className="text-right">{t('Forecast / day')}</TableHead>
                    <TableHead className="text-right">{t('Growth')}</TableHead>
                    <TableHead className="text-right">{t('Departures')}</TableHead>
                    <TableHead className="text-right">{t('Extra trucks')}</TableHead>
                    <TableHead className="text-right">{t('Cost / day')}</TableHead>
                    <TableHead className="pr-5">{t('Priority')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plan.map((p) => (
                    <TableRow key={p.lane_id} className={cn(sel.has(p.lane_id) && 'bg-primary/5')}>
                      <TableCell className="pl-5">
                        {p.booked ? (
                          <CheckCircle2 className="h-4 w-4 text-success" aria-label={t('Booked')} />
                        ) : (
                          <input type="checkbox" aria-label={`${t('Select')} ${p.lane_code}`} checked={sel.has(p.lane_id)} onChange={() => toggle(p.lane_id)} disabled={!p.extra_trucks_needed} className="accent-[var(--primary)]" />
                        )}
                      </TableCell>
                      <TableCell className="font-semibold">{p.lane_code}</TableCell>
                      <TableCell>{t(p.corridor)}</TableCell>
                      <TableCell className="text-right tabular">{num(p.daily_parcels_recent)}</TableCell>
                      <TableCell className="text-right tabular">{num(p.daily_parcels_fc)}</TableCell>
                      <TableCell className="text-right tabular text-warning">+{p.growth_pct.toFixed(0)}%</TableCell>
                      <TableCell className="text-right tabular">{p.departures_contracted} → {p.departures_required}</TableCell>
                      <TableCell className="text-right font-semibold tabular">{p.extra_trucks_needed}</TableCell>
                      <TableCell className="text-right tabular">{money(p.est_cost_eur)}</TableCell>
                      <TableCell className="pr-5"><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', PRIO_CLS[p.priority])}>{t(p.priority)}</span></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
            <Panel title={t('Network sort utilisation · 180 days')} subtitle={t('Average across hubs, with daily backlog')}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data.trend.map((d) => ({ ...d, util: +(d.utilisation * 100).toFixed(1) }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} axisLine={false} tickLine={false} minTickGap={40} />
                    <YAxis yAxisId="u" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={40} unit="%" />
                    <YAxis yAxisId="b" orientation="right" hide />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                    <ReferenceLine yAxisId="u" y={90} stroke="var(--chart-4)" strokeDasharray="4 3" />
                    <Area yAxisId="b" type="monotone" dataKey="backlog" name={t('Backlog parcels')} fill="var(--risk)" fillOpacity={0.15} stroke="none" />
                    <Line yAxisId="u" type="monotone" dataKey="util" name={t('Utilisation %')} stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('Recent bookings')} subtitle={t('Written to DEMO.LOGISTICS.LINEHAUL_BOOKINGS')}>
              {data.bookings.length ? (
                <ul className="divide-y text-sm">
                  {data.bookings.map((b) => (
                    <li key={b.booking_id} className="flex items-center gap-3 py-2">
                      <Truck className="h-4 w-4 text-primary" />
                      <span className="flex-1"><b>{b.lane_code}</b> · {b.trucks} {t('trucks')}</span>
                      <span className="tabular text-muted-foreground">{money(b.est_cost_eur)}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{b.created}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t('No bookings yet — select URGENT lanes above and book.')}</p>
              )}
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
