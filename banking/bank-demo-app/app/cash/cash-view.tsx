'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, money, num, pct, shortDate, useApi } from '@/components/kit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Truck } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Area, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Cash = {
  priority: string;
  status: { cash_status: string; atms: number; at_risk: number; cash: number }[];
  byRegion: { region: string; at_risk: number; cash_out: number; cash: number; idle_cost: number }[];
  queue: {
    atm_id: number;
    atm_code: string;
    location_type: string;
    branch_name: string;
    city: string;
    region: string;
    cit_provider: string;
    lead_time_days: number;
    cash_capacity_try: number;
    current_cash_try: number;
    on_order_cash_try: number;
    forecast_daily_cash_try: number;
    days_until_cash_out: number;
    cash_out_date: string;
    recommended_order_try: number;
    priority: string;
    withdrawals_at_risk: number;
    ordered: boolean;
  }[];
  doc: { bucket: string; atms: number }[];
  trend: { d: string; cash: number; withdrawn: number; cash_outs: number }[];
  orders: { n: number; amount: number };
};

const STATUS_ORDER = ['Cash Out', 'Critical', 'Reorder', 'Healthy', 'Idle Cash'];
const STATUS_COLOR: Record<string, string> = {
  'Cash Out': 'var(--chart-3)',
  Critical: 'var(--chart-4)',
  Reorder: 'var(--chart-5)',
  Healthy: 'var(--chart-1)',
  'Idle Cash': 'var(--chart-2)',
};

export function CashView() {
  const [priority, setPriority] = useUrlParam('priority', 'URGENT');
  const qc = useQueryClient();
  const { data, error, isPending } = useApi<Cash>(`/api/cash?priority=${priority}`);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const order = useMutation({
    mutationFn: async (atms: number[]) => {
      const r = await fetch('/api/cash/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ atms }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? t('Could not create cash orders'));
      return j as { requested: number; orders: Cash['orders'] };
    },
    onSuccess: () => {
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: [`/api/cash?priority=${priority}`] });
    },
  });

  const total = data?.status.reduce((s, x) => s + x.atms, 0) || 1;
  const status = STATUS_ORDER.map((s) => data?.status.find((x) => x.cash_status === s) ?? { cash_status: s, atms: 0, at_risk: 0, cash: 0 });
  const atRisk = status.reduce((s, x) => s + x.at_risk, 0);
  const open = (data?.queue ?? []).filter((r) => !r.ordered);
  const allSelected = open.length > 0 && open.every((r) => selected.has(r.atm_id));
  const toggle = (k: number) => setSelected((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const chosen = (data?.queue ?? []).filter((r) => selected.has(r.atm_id));
  const chosenAmt = chosen.reduce((s, r) => s + r.recommended_order_try, 0);

  return (
    <Page>
      <Hero
        eyebrow={t('ATM cash operations')}
        title={data ? t('{v} of customer withdrawals at risk before the next CIT run', { v: money(atRisk) }) : t('ATM cash operations')}
        lede={t('Cash position for all 64 ATMs, scored against the ML cash-demand forecast. Approve the urgent queue to dispatch cash-in-transit (CIT) deliveries before ATMs run dry — and stop over-loading ATMs where idle cash costs the policy rate every day.')}
      />

      {error ? (
        <Failed error={error} />
      ) : (
        <>
          <Panel delay={40} title={t('ATM cash health')} subtitle={t('{n} ATMs across 16 branches', { n: num(total) })}>
            {isPending || !data ? (
              <Loading h={80} />
            ) : (
              <>
                <div className="flex h-5 w-full overflow-hidden rounded-full" role="img" aria-label="Share of ATMs by cash status">
                  {status.map((s) => (
                    <div key={s.cash_status} title={`${t(s.cash_status)}: ${s.atms}`} style={{ width: `${(s.atms / total) * 100}%`, background: STATUS_COLOR[s.cash_status] }} />
                  ))}
                </div>
                <div className="mt-5 grid gap-5 sm:grid-cols-3 lg:grid-cols-6">
                  {status.map((s) => (
                    <div key={s.cash_status} className="min-w-0">
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="h-2 w-2 rounded-sm" style={{ background: STATUS_COLOR[s.cash_status] }} /> {t(s.cash_status)}
                      </p>
                      <p className="mt-1 font-display text-2xl font-semibold tabular">{num(s.atms)}</p>
                      <p className="text-xs text-muted-foreground">{t('{p} · {v} loaded', { p: pct(s.atms / total, 0), v: money(s.cash) })}</p>
                    </div>
                  ))}
                  <Kpi label={t('Cash orders · 7 days')} value={num(data.orders.n)} hint={t('{c} dispatched', { c: money(data.orders.amount) })} />
                </div>
              </>
            )}
          </Panel>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel title={t('Withdrawals at risk by region')} subtitle={t('Expected declined withdrawals before cash can arrive')} delay={80}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.byRegion.map((c) => ({ ...c, region: t(c.region) }))} layout="vertical" margin={{ left: 4, right: 16 }}>
                      <XAxis type="number" tickFormatter={(v) => `₺${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="region" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={112} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="at_risk" name={t('At risk (₺)')} radius={[0, 6, 6, 0]}>
                        {data.byRegion.map((c, i) => <Cell key={c.region} fill={i < 2 ? 'var(--chart-3)' : 'var(--chart-4)'} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Days of cash')} subtitle={t('ATMs per coverage band at current withdrawal rates')} delay={120}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.doc} margin={{ top: 8 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="bucket" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="atms" name={t('ATMs')} radius={[6, 6, 0, 0]}>
                        {data.doc.map((d) => (
                          <Cell key={d.bucket} fill={d.bucket === '<0.5' || d.bucket === '0.5-1' ? 'var(--chart-3)' : d.bucket === '5+' ? 'var(--chart-2)' : 'var(--chart-1)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Network cash, 180 days')} subtitle={t('End-of-day cash in ATMs vs cash withdrawn · bars = cash-out events')} delay={160}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.trend} margin={{ top: 8 }}>
                      <defs>
                        <linearGradient id="cashFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis yAxisId="l" tickFormatter={(v) => `₺${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={52} />
                      <YAxis yAxisId="r" orientation="right" hide />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar yAxisId="r" dataKey="cash_outs" name={t('Cash-out events')} fill="var(--chart-3)" barSize={3} />
                      <Area yAxisId="l" dataKey="cash" name={t('Cash in ATMs (₺)')} stroke="var(--chart-2)" fill="url(#cashFill)" strokeWidth={2} />
                      <Line yAxisId="l" dataKey="withdrawn" name={t('Withdrawn (₺)')} stroke="var(--chart-1)" dot={false} strokeWidth={1.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <Panel
            delay={200}
            title={t('Cash replenishment queue')}
            subtitle={t('Forecast-driven loads = forecast cash demand × (CIT lead time + 4 days) + safety cash − current − on order, capped at ATM capacity')}
            bodyClassName="p-0 pt-3"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Segmented label={t('Priority')} value={priority} onChange={(v) => { setPriority(v); setSelected(new Set()); }} options={[{ value: 'URGENT', label: t('Urgent') }, { value: 'SOON', label: t('Soon') }, { value: 'OK', label: t('OK') }]} />
                <Button size="sm" disabled={!chosen.length || order.isPending} onClick={() => order.mutate(chosen.map((r) => r.atm_id))}>
                  <Truck className="h-4 w-4" />
                  {order.isPending ? t('Dispatching…') : chosen.length ? t('Dispatch {n} · {v}', { n: chosen.length, v: money(chosenAmt) }) : t('Approve cash orders')}
                </Button>
              </div>
            }
          >
            {order.isSuccess && (
              <p role="status" className="mx-5 mb-3 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
                <CheckCircle2 className="h-4 w-4" /> {t('Cash orders written to DEMO.BANKING.CASH_ORDERS — {n} dispatched in the last 7 days.', { n: num(order.data.orders.n) })}
              </p>
            )}
            {order.isError && <p role="alert" className="mx-5 mb-3 rounded-lg bg-risk/10 px-3 py-2 text-sm text-risk">{(order.error as Error).message}</p>}
            {isPending || !data ? (
              <div className="p-5"><Loading /></div>
            ) : data.queue.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">{t('Nothing in this priority band.')}</p>
            ) : (
              <div className="max-h-[520px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <input type="checkbox" aria-label={t('Select all open rows')} checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(open.map((r) => r.atm_id)))} />
                      </TableHead>
                      <TableHead>{t('ATM · branch')}</TableHead>
                      <TableHead>{t('CIT provider')}</TableHead>
                      <TableHead numeric>{t('Cash now')}</TableHead>
                      <TableHead numeric>{t('Fill')}</TableHead>
                      <TableHead numeric>{t('Fcst / day')}</TableHead>
                      <TableHead numeric>{t('Cash-out in')}</TableHead>
                      <TableHead numeric>{t('Lead time')}</TableHead>
                      <TableHead numeric>{t('Load')}</TableHead>
                      <TableHead numeric>{t('At risk')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.queue.map((r) => (
                      <TableRow key={r.atm_id} className={r.ordered ? 'opacity-55' : undefined}>
                        <TableCell>
                          {r.ordered ? (
                            <CheckCircle2 className="h-4 w-4 text-success" aria-label={t('Order dispatched')} />
                          ) : (
                            <input type="checkbox" aria-label={`Select ${r.atm_code}`} checked={selected.has(r.atm_id)} onChange={() => toggle(r.atm_id)} />
                          )}
                        </TableCell>
                        <TableCell className="max-w-64">
                          <span className="block truncate font-medium">{r.atm_code} · {t(r.location_type)}</span>
                          <span className="block truncate text-xs text-muted-foreground">{r.branch_name.replace('Snow Bank ', '')} · {t(r.region)}</span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{r.cit_provider}</TableCell>
                        <TableCell numeric>{money(r.current_cash_try)}</TableCell>
                        <TableCell numeric>{pct(r.current_cash_try / r.cash_capacity_try, 0)}</TableCell>
                        <TableCell numeric>{money(r.forecast_daily_cash_try)}</TableCell>
                        <TableCell numeric>
                          <Badge variant={r.days_until_cash_out < r.lead_time_days ? 'destructive' : 'warning'}>
                            {r.days_until_cash_out < 0.15 ? t('Empty now') : `${num(r.days_until_cash_out, 1)}${t('d')}`}
                          </Badge>
                        </TableCell>
                        <TableCell numeric>{r.lead_time_days}{t('d')}</TableCell>
                        <TableCell numeric className="font-semibold">{money(r.recommended_order_try)}</TableCell>
                        <TableCell numeric className="text-risk">{money(r.withdrawals_at_risk)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>
        </>
      )}
    </Page>
  );
}
