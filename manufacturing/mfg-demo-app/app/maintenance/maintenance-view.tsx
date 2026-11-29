'use client';

import { CHART_THEME, ChartTooltip } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, money, num, pct, shortDate, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Send } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Machine = {
  equipment_id: number; equnr: string; equipment_name: string; equipment_type: string; manufacturer: string; plant_code: string; plant_name: string;
  line_name: string; device_id: string; health: number; risk_level: string; vib: number; vib_base: number; temp: number; temp_limit: number;
  failure_prob: number; last_pm: string | null; next_pm: string | null; days_since_pm: number; breakdowns_90d: number; breakdown_cost: number; action: string; notified: boolean;
};
type Data = {
  machines: Machine[];
  plan: { line_id: number; line_name: string; plant_code: string; line_type: string; forecast_30d: number; capacity_30d: number; utilization: number; gap: number; extra_shifts: number; min_health: number; worst_machine: string; action: string; priority: string; oee_14d: number }[];
  stock: { plant_code: string; plant_name: string; material: string; material_name: string; vendor: string; lead_time: number; on_hand: number; on_order: number; cover: number; status: string; suggested: number; at_risk: number }[];
  stockStatus: { status: string; n: number; value: number }[];
  vib: { equipment_name: string; d: string; vib: number }[];
  notifications: { qmnum: string; created: string; equnr: string; equipment_name: string; werks: string; priority: string; text: string; status: string }[];
  breakdowns: { werks: string; city: string; breakdowns: number; preventive: number; cost: number; downtime_h: number }[];
};

const RISK_TONE: Record<string, string> = { Critical: 'bg-risk/15 text-risk', Warning: 'bg-warning/15 text-warning', Healthy: 'bg-success/15 text-success' };
const PRIO_TONE: Record<string, string> = { URGENT: 'bg-risk/15 text-risk', SOON: 'bg-warning/15 text-warning', OK: 'bg-success/15 text-success' };
const STOCK_COLORS: Record<string, string> = { 'Out of Stock': 'var(--chart-3)', Critical: '#ff6b4a', Reorder: 'var(--chart-4)', Healthy: 'var(--chart-2)', Overstock: 'var(--chart-5)' };
const LINE_COLORS = ['var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-2)'];

export function MaintenanceView() {
  const { data, error, isPending } = useApi<Data>('/api/maintenance');
  const qc = useQueryClient();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const notify = useMutation({
    mutationFn: async (equnrs: string[]) => {
      const r = await fetch('/api/maintenance/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ equnrs }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Failed');
      return j as { requested: number; open: number };
    },
    onSuccess: () => {
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ['/api/maintenance'] });
    },
  });

  const machines = useMemo(() => (data ? (showAll ? data.machines : data.machines.filter((m) => m.risk_level !== 'Healthy' || m.days_since_pm > 60)) : []), [data, showAll]);
  const vibSeries = useMemo(() => {
    if (!data) return { rows: [] as Record<string, number | string>[], names: [] as string[] };
    const names = [...new Set(data.vib.map((v) => v.equipment_name))];
    const byDay = new Map<string, Record<string, number | string>>();
    for (const v of data.vib) {
      const r = byDay.get(v.d) ?? { d: v.d };
      r[v.equipment_name] = v.vib;
      byDay.set(v.d, r);
    }
    return { rows: [...byDay.values()].sort((a, b) => String(a.d).localeCompare(String(b.d))), names };
  }, [data]);
  const critical = data?.machines.filter((m) => m.risk_level === 'Critical') ?? [];
  const totalStock = data?.stockStatus.reduce((s, x) => s + x.n, 0) ?? 1;

  const toggle = (e: string) => setSel((s) => { const n = new Set(s); if (n.has(e)) n.delete(e); else n.add(e); return n; });

  return (
    <Page>
      <Hero
        eyebrow={t('Maintenance & supply · IoT condition + SAP PM + MM')}
        title={t('Fix it before it breaks')}
        lede={data ? t('{c} machines are critical and {w} need attention. IoT vibration and temperature are joined to SAP equipment and maintenance history — raise the SAP PM notification right here.', { c: critical.length, w: data.machines.filter((m) => m.risk_level === 'Warning').length }) : t('Loading…')}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={420} /> : (
        <>
          <Panel
            title={t('Machine health queue')}
            subtitle={t('Health score = IoT vibration/temperature vs limits, PM overdue and recent breakdowns · select machines and raise SAP PM notifications')}
            action={
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs text-muted-foreground underline-offset-2 hover:underline">{showAll ? t('Show at-risk only') : t('Show all 48')}</button>
                <Button size="sm" disabled={!sel.size || notify.isPending} onClick={() => notify.mutate([...sel])}>
                  <Send className="mr-1.5 h-3.5 w-3.5" />{notify.isPending ? t('Sending…') : t('Raise PM notification ({n})', { n: sel.size })}
                </Button>
              </div>
            }
          >
            {notify.isSuccess && (
              <p className="mb-3 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
                <CheckCircle2 className="h-4 w-4" />{t('Notifications written to PM_NOTIFICATIONS (status OUTBOUND_TO_SAP) · {n} open this week', { n: notify.data.open })}
              </p>
            )}
            {notify.isError && <p className="mb-3 rounded-lg bg-risk/10 px-3 py-2 text-sm text-risk">{(notify.error as Error).message}</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="w-8 py-2" />
                    <th className="pr-3 font-medium">{t('Machine')}</th>
                    <th className="pr-3 font-medium">{t('Line')}</th>
                    <th className="pr-3 text-right font-medium">{t('Health')}</th>
                    <th className="pr-3 text-right font-medium">{t('Vibration')}</th>
                    <th className="pr-3 text-right font-medium">{t('Temp')}</th>
                    <th className="pr-3 text-right font-medium">{t('Fail 7d')}</th>
                    <th className="pr-3 font-medium">{t('Last PM (SAP)')}</th>
                    <th className="font-medium">{t('Recommended action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {machines.map((m) => (
                    <tr key={m.equnr} className={cn('border-t', sel.has(m.equnr) && 'bg-primary/5')}>
                      <td className="py-2">
                        <input type="checkbox" aria-label={t('Select {m}', { m: m.equipment_name })} disabled={m.notified} checked={sel.has(m.equnr)} onChange={() => toggle(m.equnr)} className="h-4 w-4 accent-[var(--primary)]" />
                      </td>
                      <td className="pr-3">
                        <Link href={`/predictive?eq=${m.equipment_id}`} className="block font-medium hover:text-primary hover:underline">{m.equipment_name}</Link>
                        <span className="block text-xs text-muted-foreground">EQUNR {m.equnr} · {m.device_id} · {m.manufacturer}</span>
                      </td>
                      <td className="pr-3 text-muted-foreground">{m.line_name}</td>
                      <td className="pr-3 text-right"><span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold tabular', RISK_TONE[m.risk_level])}>{m.health}</span></td>
                      <td className={cn('pr-3 text-right tabular', m.vib > 7.1 ? 'font-semibold text-risk' : m.vib > 4.5 && 'text-warning')}>{m.vib} <span className="text-xs text-muted-foreground">/ {m.vib_base}</span></td>
                      <td className={cn('pr-3 text-right tabular', m.temp > m.temp_limit * 0.9 && 'text-warning')}>{m.temp}°C</td>
                      <td className="pr-3 text-right tabular">{pct(m.failure_prob, 0)}</td>
                      <td className={cn('pr-3 tabular', m.days_since_pm > 60 && 'font-semibold text-risk')}>{m.last_pm ? shortDate(m.last_pm) : '—'} <span className="text-xs text-muted-foreground">({m.days_since_pm}{t('d')})</span></td>
                      <td className="text-xs">{m.notified ? <span className="font-semibold text-success">{t('Notification sent')}</span> : t(m.action)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <Panel title={t('Vibration trend · machines at risk')} subtitle={t('Daily average from raw IoT JSON payloads · ISO 10816 alarm at 7.1 mm/s')} delay={80}>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={vibSeries.rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tickFormatter={(v) => shortDate(String(v))} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={30} />
                    <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={36} />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                    <ReferenceLine y={7.1} stroke="var(--chart-3)" strokeDasharray="4 4" label={{ value: t('Alarm 7.1'), fill: 'var(--chart-3)', fontSize: 10, position: 'insideTopLeft' }} />
                    <ReferenceLine y={4.5} stroke="var(--chart-4)" strokeDasharray="2 4" />
                    {vibSeries.names.map((n, i) => <Line key={n} type="monotone" dataKey={n} stroke={LINE_COLORS[i % LINE_COLORS.length]} dot={false} strokeWidth={2} connectNulls />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('SAP PM activity · last 90 days')} subtitle={t('Breakdown (PM01) vs preventive (PM02) orders by plant')} delay={120}>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2 font-medium">{t('Plant')}</th><th className="text-right font-medium">PM01</th><th className="text-right font-medium">PM02</th><th className="text-right font-medium">{t('Downtime')}</th><th className="text-right font-medium">{t('Cost')}</th></tr></thead>
                <tbody>
                  {data.breakdowns.map((b) => (
                    <tr key={b.werks} className="border-t"><td className="py-2">{b.werks} · {b.city}</td><td className="text-right tabular text-risk">{b.breakdowns}</td><td className="text-right tabular">{b.preventive}</td><td className="text-right tabular">{num(b.downtime_h)} h</td><td className="text-right font-semibold tabular">{money(b.cost)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('Latest notifications to SAP')}</p>
              <ul className="mt-2 space-y-1.5 text-xs">
                {data.notifications.length === 0 && <li className="text-muted-foreground">{t('None yet — select machines above and raise one.')}</li>}
                {data.notifications.slice(0, 5).map((n) => (
                  <li key={n.qmnum} className="flex items-center gap-2"><span className="font-mono text-muted-foreground">{n.created}</span><span className="truncate">{n.equipment_name}</span><span className="ml-auto shrink-0 rounded bg-secondary px-1.5 py-0.5">{n.priority}</span></li>
                ))}
              </ul>
            </Panel>
          </div>

          <Panel title={t('Production action plan · next 30 days')} subtitle={t('ML forecast vs capacity per line, combined with machine health (06_forecasting_and_action_plan.sql)')} delay={160}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className="py-2 pr-3 font-medium">{t('Priority')}</th><th className="pr-3 font-medium">{t('Line')}</th><th className="pr-3 text-right font-medium">{t('Forecast 30d')}</th><th className="pr-3 text-right font-medium">{t('Capacity 30d')}</th><th className="pr-3 text-right font-medium">{t('Utilization')}</th><th className="pr-3 text-right font-medium">{t('Extra shifts')}</th><th className="font-medium">{t('Recommended action')}</th></tr>
                </thead>
                <tbody>
                  {data.plan.map((p) => (
                    <tr key={p.line_id} className="border-t">
                      <td className="py-2 pr-3"><span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', PRIO_TONE[p.priority])}>{t(p.priority)}</span></td>
                      <td className="pr-3">{p.line_name}</td>
                      <td className="pr-3 text-right tabular">{num(p.forecast_30d)}</td>
                      <td className="pr-3 text-right tabular">{num(p.capacity_30d)}</td>
                      <td className={cn('pr-3 text-right font-semibold tabular', p.utilization > 1 ? 'text-risk' : p.utilization > 0.92 && 'text-warning')}>{pct(p.utilization, 0)}</td>
                      <td className="pr-3 text-right tabular">{p.extra_shifts || '—'}</td>
                      <td className="text-xs">{t(p.action)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title={t('Raw material stock (SAP MARD)')} subtitle={t('Coverage vs reorder point and safety stock · items needing action')} delay={200}>
            <div className="mb-4 flex h-4 w-full overflow-hidden rounded-full" role="img" aria-label="Stock status share">
              {['Out of Stock', 'Critical', 'Reorder', 'Healthy', 'Overstock'].map((s) => {
                const n = data.stockStatus.find((x) => x.status === s)?.n ?? 0;
                return <div key={s} title={`${t(s)}: ${n}`} style={{ width: `${(n / totalStock) * 100}%`, background: STOCK_COLORS[s] }} />;
              })}
            </div>
            <div className="mb-4 flex flex-wrap gap-4 text-xs">
              {['Out of Stock', 'Critical', 'Reorder', 'Healthy', 'Overstock'].map((s) => (
                <span key={s} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STOCK_COLORS[s] }} />{t(s)} · {data.stockStatus.find((x) => x.status === s)?.n ?? 0}</span>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className="py-2 pr-3 font-medium">{t('Status')}</th><th className="pr-3 font-medium">{t('Plant')}</th><th className="pr-3 font-medium">{t('Material')}</th><th className="pr-3 font-medium">{t('Vendor')}</th><th className="pr-3 text-right font-medium">{t('Days of cover')}</th><th className="pr-3 text-right font-medium">{t('Lead time')}</th><th className="pr-3 text-right font-medium">{t('Suggested PO')}</th><th className="text-right font-medium">{t('Value at risk')}</th></tr>
                </thead>
                <tbody>
                  {data.stock.map((s) => (
                    <tr key={s.plant_code + s.material} className="border-t">
                      <td className="py-2 pr-3"><span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: `color-mix(in oklab, ${STOCK_COLORS[s.status]} 18%, transparent)`, color: STOCK_COLORS[s.status] }}>{t(s.status)}</span></td>
                      <td className="pr-3">{s.plant_code}</td>
                      <td className="pr-3">{s.material_name} <span className="font-mono text-xs text-muted-foreground">{s.material}</span></td>
                      <td className="pr-3 text-muted-foreground">{s.vendor}</td>
                      <td className="pr-3 text-right tabular">{s.cover}</td>
                      <td className="pr-3 text-right tabular">{s.lead_time} {t('d')}</td>
                      <td className="pr-3 text-right tabular">{num(s.suggested)}</td>
                      <td className="text-right font-semibold tabular">{money(s.at_risk)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </Page>
  );
}
