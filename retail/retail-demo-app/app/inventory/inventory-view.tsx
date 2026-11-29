'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, money, num, pct, shortDate, useApi } from '@/components/kit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, PackagePlus } from 'lucide-react';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Inv = {
  priority: string;
  status: { stock_status: string; skus: number; at_risk: number; value: number }[];
  byCat: { category: string; at_risk: number; oos: number; value: number; dos: number }[];
  queue: {
    store_id: number;
    product_id: number;
    store_name: string;
    region: string;
    sku: string;
    product_name: string;
    category: string;
    supplier: string;
    lead_time_days: number;
    on_hand_units: number;
    on_order_units: number;
    forecast_daily_units: number;
    days_until_stockout: number;
    stockout_date: string;
    recommended_order_qty: number;
    priority: string;
    est_cost: number;
    revenue_at_risk: number;
    ordered: boolean;
  }[];
  dos: { bucket: string; skus: number }[];
  trend: { d: string; value: number; stockouts: number }[];
  orders: { n: number; units: number; cost: number };
};

const STATUS_ORDER = ['Out of Stock', 'Critical', 'Reorder', 'Healthy', 'Overstock'];
const STATUS_COLOR: Record<string, string> = {
  'Out of Stock': 'var(--chart-3)',
  Critical: 'var(--chart-4)',
  Reorder: 'var(--chart-5)',
  Healthy: 'var(--chart-1)',
  Overstock: 'var(--chart-2)',
};

export function InventoryView() {
  const [priority, setPriority] = useUrlParam('priority', 'URGENT');
  const qc = useQueryClient();
  const { data, error, isPending } = useApi<Inv>(`/api/inventory?priority=${priority}`);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const po = useMutation({
    mutationFn: async (items: { store_id: number; product_id: number }[]) => {
      const r = await fetch('/api/inventory/po', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? t('Could not create purchase orders'));
      return j as { requested: number; orders: Inv['orders'] };
    },
    onSuccess: () => {
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: [`/api/inventory?priority=${priority}`] });
    },
  });

  const total = data?.status.reduce((s, x) => s + x.skus, 0) ?? 1;
  const status = STATUS_ORDER.map((s) => data?.status.find((x) => x.stock_status === s) ?? { stock_status: s, skus: 0, at_risk: 0, value: 0 });
  const atRisk = status.reduce((s, x) => s + x.at_risk, 0);
  const keyOf = (r: Inv['queue'][number]) => `${r.store_id}-${r.product_id}`;
  const open = (data?.queue ?? []).filter((r) => !r.ordered);
  const allSelected = open.length > 0 && open.every((r) => selected.has(keyOf(r)));
  const toggle = (k: string) => setSelected((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const chosen = (data?.queue ?? []).filter((r) => selected.has(keyOf(r)));

  return (
    <Page>
      <Hero
        eyebrow={t('Stock & replenishment')}
        title={data ? t('{v} of revenue is at risk from thin shelves', { v: money(atRisk) }) : t('Stock & replenishment')}
        lede={t('Inventory positions for every store × SKU, scored against the ML demand forecast. Approve the urgent queue to raise purchase orders before shelves go empty.')}
      />

      {error ? (
        <Failed error={error} />
      ) : (
        <>
          <Panel delay={40} title={t('Stock health')} subtitle={t('{n} store × SKU positions', { n: num(total) })}>
            {isPending || !data ? (
              <Loading h={80} />
            ) : (
              <>
                <div className="flex h-5 w-full overflow-hidden rounded-full" role="img" aria-label="Share of positions by stock status">
                  {status.map((s) => (
                    <div key={s.stock_status} title={`${t(s.stock_status)}: ${s.skus}`} style={{ width: `${(s.skus / total) * 100}%`, background: STATUS_COLOR[s.stock_status] }} />
                  ))}
                </div>
                <div className="mt-5 grid gap-5 sm:grid-cols-3 lg:grid-cols-6">
                  {status.map((s) => (
                    <div key={s.stock_status} className="min-w-0">
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="h-2 w-2 rounded-sm" style={{ background: STATUS_COLOR[s.stock_status] }} /> {t(s.stock_status)}
                      </p>
                      <p className="mt-1 font-display text-2xl font-semibold tabular">{num(s.skus)}</p>
                      <p className="text-xs text-muted-foreground">{t('{p} · {v} held', { p: pct(s.skus / total, 0), v: money(s.value) })}</p>
                    </div>
                  ))}
                  <Kpi label={t('POs raised · 7 days')} value={num(data.orders.n)} hint={t('{u} units · {c}', { u: num(data.orders.units), c: money(data.orders.cost) })} />
                </div>
              </>
            )}
          </Panel>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel title={t('Revenue at risk by category')} subtitle={t('Lost sales expected over supplier lead time')} delay={80} className="lg:col-span-1">
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.byCat.map((c) => ({ ...c, category: t(c.category) }))} layout="vertical" margin={{ left: 4, right: 16 }}>
                      <XAxis type="number" tickFormatter={(v) => `$${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="category" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={112} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="at_risk" name={t('At risk ($)')} radius={[0, 6, 6, 0]}>
                        {data.byCat.map((c, i) => <Cell key={c.category} fill={i < 3 ? 'var(--chart-3)' : 'var(--chart-4)'} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Days of supply')} subtitle={t('Number of positions per coverage band')} delay={120}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.dos} margin={{ top: 8 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="bucket" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={40} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="skus" name={t('Positions')} radius={[6, 6, 0, 0]}>
                        {data.dos.map((d) => (
                          <Cell key={d.bucket} fill={d.bucket === '0' || d.bucket === '1-6' ? 'var(--chart-3)' : d.bucket === '60+' ? 'var(--chart-2)' : 'var(--chart-1)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Inventory value, 180 days')} subtitle={t('At cost, all stores')} delay={160}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.trend} margin={{ top: 8 }}>
                      <defs>
                        <linearGradient id="invFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis tickFormatter={(v) => `$${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={52} domain={['auto', 'auto']} />
                      <Tooltip content={<ChartTooltip />} />
                      <Area dataKey="value" name={t('Inventory ($)')} stroke="var(--chart-2)" fill="url(#invFill)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <Panel
            delay={200}
            title={t('Replenishment queue')}
            subtitle={t('Forecast-driven order quantities = demand over lead time + 14 days + safety stock − on hand − on order')}
            bodyClassName="p-0 pt-3"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Segmented label={t('Priority')} value={priority} onChange={(v) => { setPriority(v); setSelected(new Set()); }} options={[{ value: 'URGENT', label: t('Urgent') }, { value: 'SOON', label: t('Soon') }, { value: 'OK', label: t('OK') }]} />
                <Button size="sm" disabled={!chosen.length || po.isPending} onClick={() => po.mutate(chosen.map((r) => ({ store_id: r.store_id, product_id: r.product_id })))}>
                  <PackagePlus className="h-4 w-4" />
                  {po.isPending ? t('Raising…') : chosen.length ? t('Approve {n} PO(s)', { n: chosen.length }).replace('PO(s)', chosen.length === 1 ? 'PO' : 'POs') : t('Approve POs')}
                </Button>
              </div>
            }
          >
            {po.isSuccess && (
              <p role="status" className="mx-5 mb-3 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
                <CheckCircle2 className="h-4 w-4" /> {t('Purchase orders written to DEMO.RETAIL.PURCHASE_ORDERS — {n} raised in the last 7 days.', { n: num(po.data.orders.n) })}
              </p>
            )}
            {po.isError && <p role="alert" className="mx-5 mb-3 rounded-lg bg-risk/10 px-3 py-2 text-sm text-risk">{(po.error as Error).message}</p>}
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
                        <input
                          type="checkbox"
                          aria-label={t('Select all open rows')}
                          checked={allSelected}
                          onChange={() => setSelected(allSelected ? new Set() : new Set(open.map(keyOf)))}
                        />
                      </TableHead>
                      <TableHead>{t('SKU · store')}</TableHead>
                      <TableHead>{t('Supplier')}</TableHead>
                      <TableHead numeric>{t('On hand')}</TableHead>
                      <TableHead numeric>{t('Fcst / day')}</TableHead>
                      <TableHead numeric>{t('Stock-out in')}</TableHead>
                      <TableHead numeric>{t('Lead time')}</TableHead>
                      <TableHead numeric>{t('Order qty')}</TableHead>
                      <TableHead numeric>{t('Cost')}</TableHead>
                      <TableHead numeric>{t('Rev. at risk')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.queue.map((r) => {
                      const k = keyOf(r);
                      return (
                        <TableRow key={k} className={r.ordered ? 'opacity-55' : undefined}>
                          <TableCell>
                            {r.ordered ? (
                              <CheckCircle2 className="h-4 w-4 text-success" aria-label={t('Order raised')} />
                            ) : (
                              <input type="checkbox" aria-label={`Select ${r.product_name} at ${r.store_name}`} checked={selected.has(k)} onChange={() => toggle(k)} />
                            )}
                          </TableCell>
                          <TableCell className="max-w-64">
                            <span className="block truncate font-medium">{r.product_name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{r.store_name.replace('Snow Mart ', '')} · {t(r.category)}</span>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{r.supplier}</TableCell>
                          <TableCell numeric>{num(r.on_hand_units)}</TableCell>
                          <TableCell numeric>{num(r.forecast_daily_units, 1)}</TableCell>
                          <TableCell numeric>
                            <Badge variant={r.days_until_stockout < r.lead_time_days ? 'destructive' : 'warning'}>
                              {r.days_until_stockout <= 0 ? t('Out now') : `${num(r.days_until_stockout, 0)}${t('d')}`}
                            </Badge>
                          </TableCell>
                          <TableCell numeric>{r.lead_time_days}{t('d')}</TableCell>
                          <TableCell numeric className="font-semibold">{num(r.recommended_order_qty)}</TableCell>
                          <TableCell numeric>{money(r.est_cost)}</TableCell>
                          <TableCell numeric className="text-risk">{money(r.revenue_at_risk)}</TableCell>
                        </TableRow>
                      );
                    })}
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
