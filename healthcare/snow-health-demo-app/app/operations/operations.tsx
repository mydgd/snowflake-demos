'use client';

import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, money, num, occColor, pct, shortDate, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { Button } from '@/components/ui/button';
import { DEPT_LIST } from '@/lib/lists';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import { BedDouble, Check, Package, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Area, Bar, ComposedChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Bed = { hospital_id: number; city: string; dept_id: number; dept: string; capacity: number; overflow: number; occupied: number; available: number; occupancy: number; nurses: number; nurse_gap: number; ppn: number; status: string };
type Cap = { hospital_id: number; city: string; dept_id: number; dept: string; capacity: number; occupied: number; current_occ: number; projected_occ: number; peak_beds: number; overflow_beds: number; extra_nurses: number; priority: string; actioned: boolean };
type Sup = { hospital_id: number; hospital: string; supply_id: number; supply: string; category: string; supplier: string; on_hand: number; on_order: number; dos: number; lead: number; status: string; qty: number; cost: number; actioned: boolean };
type Data = {
  beds: Bed[];
  supplyStatus: { status: string; n: number; value: number }[];
  supplyCats: { category: string; shortages: number; order_cost: number; value: number }[];
  history: { d: string; value: number; shortages: number }[];
  capacityQueue: Cap[];
  supplyQueue: Sup[];
  actions: { id: string; ts: string; type: string; city: string; dept: string | null; supply: string | null; qty: number; cost: number; status: string }[];
};

const STATUS_COLORS: Record<string, string> = { 'Out of Stock': 'var(--risk)', Critical: '#f97316', Reorder: 'var(--warning)', Healthy: 'var(--success)', Overstock: 'var(--chart-2)' };
const STATUS_ORDER = ['Out of Stock', 'Critical', 'Reorder', 'Healthy', 'Overstock'];
const TT = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };

function BedGrid({ beds }: { beds: Bed[] }) {
  const cities = [...new Map(beds.map((b) => [b.hospital_id, b.city])).entries()];
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[760px] gap-[3px] text-[11px]" style={{ gridTemplateColumns: `8.5rem repeat(${DEPT_LIST.length}, 1fr)` }}>
        <span />
        {DEPT_LIST.map((d) => <span key={d} className="truncate px-0.5 text-center text-[10px] text-muted-foreground" title={t(d)}>{t(d)}</span>)}
        {cities.map(([id, city]) => (
          <div key={id} className="contents">
            <Link href={`/twin?hospital=${id}`} className="self-center truncate font-medium hover:text-primary hover:underline">{city}</Link>
            {DEPT_LIST.map((d) => {
              const b = beds.find((x) => x.hospital_id === id && x.dept === d);
              if (!b) return <span key={d} />;
              return (
                <span key={d} title={`${city} · ${t(d)} · ${b.occupied}/${b.capacity + b.overflow} · ${t('{n} nurses', { n: b.nurses })}${b.nurse_gap > 0 ? ` (-${b.nurse_gap})` : ''}`}
                  className={cn('flex h-8 flex-col items-center justify-center rounded-[4px] font-semibold tabular text-white transition-colors duration-700', b.nurse_gap > 0 && 'ring-2 ring-inset ring-white/70')}
                  style={{ background: `color-mix(in oklab, ${occColor(b.occupancy)} ${Math.round(45 + 50 * Math.min(1, b.occupancy))}%, var(--card))` }}>
                  {Math.round(100 * b.occupancy)}
                  {b.overflow > 0 && <span className="text-[8px] font-normal leading-none">+{b.overflow}</span>}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{t('Cell = occupancy % of staffed beds · white ring = nurse shortage · +n = overflow beds open')}</p>
    </div>
  );
}

export function Operations() {
  const { tick } = useLive();
  const qc = useQueryClient();
  const { data, error, isPending } = useApi<Data>('/api/operations', { key: [Math.floor(tick / 3)] });
  const [queue, setQueue] = useState<'capacity' | 'supply'>('capacity');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => setSel(new Set()), [queue]);

  const beds = data?.beds ?? [];
  const occupied = beds.reduce((s, b) => s + b.occupied, 0);
  const capacity = beds.reduce((s, b) => s + b.capacity + b.overflow, 0);
  const gap = beds.reduce((s, b) => s + Math.max(0, b.nurse_gap), 0);
  const critical = beds.filter((b) => b.status === 'Critical').length;
  const statusTotal = (data?.supplyStatus ?? []).reduce((s, x) => s + x.n, 0) || 1;
  const shortages = (data?.supplyStatus ?? []).filter((x) => x.status === 'Out of Stock' || x.status === 'Critical').reduce((s, x) => s + x.n, 0);

  const keyOf = (x: Cap | Sup) => ('dept_id' in x ? `${x.hospital_id}-${x.dept_id}` : `${x.hospital_id}-${(x as Sup).supply_id}`);
  const rowsQ: (Cap | Sup)[] = queue === 'capacity' ? data?.capacityQueue ?? [] : data?.supplyQueue ?? [];
  const toggle = (k: string) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  async function act(kind: 'overflow' | 'staff' | 'supply') {
    const items = rowsQ.filter((x) => sel.has(keyOf(x))).map((x) => ('dept_id' in x ? { hospital_id: x.hospital_id, dept_id: x.dept_id } : { hospital_id: x.hospital_id, supply_id: (x as Sup).supply_id }));
    if (!items.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/operations/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, items }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg(t('{c} actions written to HC_ACTIONS · {u} units · {m} est. cost{s}', { c: j.created, u: num(j.units), m: money(j.cost), s: j.skipped ? t(' · {n} skipped (already actioned this week)', { n: j.skipped }) : '' }));
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ['/api/operations'] });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t('Action failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <Hero
        eyebrow={t('Operations · beds, staffing, supplies')}
        title={t('Act before the pressure hits')}
        lede={t('Live bed and staffing position for every department, medical supply status, and a forecast-driven action queue. Approving writes back to Snowflake — the twin, Command Center and CoWork see it instantly.')}
      />
      {error && <Failed error={error} />}

      {isPending || !data ? <Loading h={100} /> : (
        <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6" delay={40}>
          <Kpi label={t('Beds occupied')} value={`${num(occupied)} / ${num(capacity)}`} hint={pct(occupied / Math.max(1, capacity))} />
          <Kpi label={t('Departments ≥ 95%')} value={num(critical)} hint={t('critical capacity')} />
          <Kpi label={t('Nurse gap')} value={num(gap)} hint={t('nurses short on this shift')} />
          <Kpi label={t('Supply shortages')} value={num(shortages)} hint={t('out of stock or critical')} />
          <Kpi label={t('Capacity actions due')} value={num(data.capacityQueue.filter((x) => !x.actioned).length)} hint={t('from the 14-day forecast')} />
          <Kpi label={t('Supply on hand')} value={money((data.supplyStatus ?? []).reduce((s, x) => s + x.value, 0))} hint={t('inventory value')} />
        </Panel>
      )}

      <Panel title={t('Bed board')} subtitle={t('Every hospital × department · refreshes with the live stream')} delay={80} action={<BedDouble className="h-4 w-4 text-muted-foreground" />}>
        {data ? <BedGrid beds={data.beds} /> : <Loading h={300} />}
      </Panel>

      <Panel
        title={t('Action queue')}
        subtitle={queue === 'capacity' ? t('From CAPACITY_PLAN: projected 14-day occupancy from the ML admissions forecast') : t('From V_SUPPLY_STATUS: items below reorder point, with suggested order quantity')}
        delay={120}
        action={<Segmented label={t('Queue')} value={queue} onChange={setQueue} options={[{ value: 'capacity', label: t('Beds & staff') }, { value: 'supply', label: t('Supplies') }]} />}
      >
        {!data ? <Loading h={260} /> : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{t('{n} selected', { n: sel.size })}</span>
              <Button size="sm" variant="outline" onClick={() => setSel(new Set(rowsQ.filter((x) => !x.actioned).map(keyOf)))}>{t('Select all open')}</Button>
              {queue === 'capacity' ? (
                <>
                  <Button size="sm" disabled={busy || !sel.size} onClick={() => act('overflow')}><BedDouble className="mr-1 h-4 w-4" />{t('Open overflow beds')}</Button>
                  <Button size="sm" variant="secondary" disabled={busy || !sel.size} onClick={() => act('staff')}><Users className="mr-1 h-4 w-4" />{t('Call in nurses')}</Button>
                </>
              ) : (
                <Button size="sm" disabled={busy || !sel.size} onClick={() => act('supply')}><Package className="mr-1 h-4 w-4" />{t('Approve supply orders')}</Button>
              )}
              {msg && <span className="flash-in text-xs font-medium text-success">{msg}</span>}
            </div>
            <div className="max-h-[420px] overflow-auto px-1">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                  {queue === 'capacity' ? (
                    <tr><th className="w-10" /><th className="py-2">{t('Hospital')}</th><th>{t('Department')}</th><th className="text-right">{t('Now')}</th><th className="text-right">{t('Projected 14d')}</th><th className="text-right">{t('P95 peak beds')}</th><th className="text-right">{t('Overflow beds')}</th><th className="text-right">{t('Extra nurses')}</th><th className="text-right">{t('Priority')}</th></tr>
                  ) : (
                    <tr><th className="w-10" /><th className="py-2">{t('Hospital')}</th><th>{t('Supply')}</th><th>{t('Supplier')}</th><th className="text-right">{t('On hand')}</th><th className="text-right">{t('Days of supply')}</th><th className="text-right">{t('Order qty')}</th><th className="text-right">{t('Cost')}</th><th className="text-right">{t('Status')}</th></tr>
                  )}
                </thead>
                <tbody>
                  {rowsQ.map((x) => {
                    const k = keyOf(x);
                    return (
                      <tr key={k} className={cn('border-t border-border/60', x.actioned && 'opacity-50')}>
                        <td className="py-1.5 pl-1.5 pr-2 align-middle">
                          {x.actioned ? <Check className="h-4 w-4 text-success" /> : (
                            <input type="checkbox" aria-label={t('Select')} checked={sel.has(k)} onChange={() => toggle(k)} className="h-4 w-4 accent-[var(--primary)]" />
                          )}
                        </td>
                        {'dept_id' in x ? (
                          <>
                            <td className="py-1.5 font-medium">{x.city}</td>
                            <td>{t(x.dept)}</td>
                            <td className="text-right tabular" style={{ color: occColor(x.current_occ) }}>{pct(x.current_occ, 0)}</td>
                            <td className="text-right font-semibold tabular" style={{ color: occColor(x.projected_occ) }}>{pct(x.projected_occ, 0)}</td>
                            <td className="text-right tabular">{num(x.peak_beds)} / {num(x.capacity)}</td>
                            <td className="text-right tabular">{num(x.overflow_beds)}</td>
                            <td className="text-right tabular">{num(x.extra_nurses)}</td>
                            <td className="text-right"><span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', x.priority === 'URGENT' ? 'bg-risk/15 text-risk' : 'bg-warning/15 text-warning')}>{t(x.priority)}</span></td>
                          </>
                        ) : (
                          <>
                            <td className="py-1.5 font-medium">{(x as Sup).hospital.replace('Snow Health ', '')}</td>
                            <td>{t((x as Sup).supply)}</td>
                            <td className="text-muted-foreground">{(x as Sup).supplier}</td>
                            <td className="text-right tabular">{num((x as Sup).on_hand)}{(x as Sup).on_order > 0 && <span className="text-muted-foreground"> +{num((x as Sup).on_order)}</span>}</td>
                            <td className="text-right tabular">{Number((x as Sup).dos).toFixed(1)}</td>
                            <td className="text-right tabular">{num((x as Sup).qty)}</td>
                            <td className="text-right tabular">{money((x as Sup).cost)}</td>
                            <td className="text-right"><span className="rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ color: STATUS_COLORS[(x as Sup).status], background: `color-mix(in oklab, ${STATUS_COLORS[(x as Sup).status]} 15%, transparent)` }}>{t((x as Sup).status)}</span></td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!rowsQ.length && <p className="py-6 text-center text-sm text-muted-foreground">{t('Nothing to action right now.')}</p>}
            </div>
          </>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title={t('Supply status')} subtitle={t('Share of hospital × supply positions')} delay={160}>
          {data ? (
            <div className="space-y-4">
              <div className="flex h-4 overflow-hidden rounded-full">
                {STATUS_ORDER.map((s) => { const x = data.supplyStatus.find((y) => y.status === s); return x ? <div key={s} style={{ width: `${(100 * x.n) / statusTotal}%`, background: STATUS_COLORS[s] }} title={`${t(s)} · ${x.n}`} /> : null; })}
              </div>
              <ul className="space-y-1.5 text-sm">
                {STATUS_ORDER.map((s) => { const x = data.supplyStatus.find((y) => y.status === s); return (
                  <li key={s} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS_COLORS[s] }} />{t(s)}</span><span className="tabular">{num(x?.n ?? 0)}</span></li>
                ); })}
              </ul>
              <ul className="space-y-1 border-t pt-3 text-xs">
                {data.supplyCats.map((c) => (
                  <li key={c.category} className="flex justify-between"><span>{t(c.category)}</span><span className="tabular text-muted-foreground">{t('{n} short · {m} to order', { n: c.shortages, m: money(c.order_cost) })}</span></li>
                ))}
              </ul>
            </div>
          ) : <Loading h={260} />}
        </Panel>
        <Panel className="lg:col-span-2" title={t('Supply inventory · last 180 days')} subtitle={t('Inventory value (area) and items short (bars) — shortages climb with the flu season')} delay={200}>
          {data ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.history} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={(v) => `₺${formatTick(v)}`} axisLine={false} tickLine={false} width={52} />
                  <YAxis yAxisId="r" orientation="right" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={32} />
                  <Tooltip contentStyle={TT} labelFormatter={(l) => shortDate(String(l))} formatter={(v, n) => [n === 'value' ? money(Number(v)) : num(Number(v)), n === 'value' ? t('Inventory value') : t('Items short')]} />
                  <Area yAxisId="l" dataKey="value" fill="var(--chart-1)" fillOpacity={0.2} stroke="var(--chart-1)" />
                  <Bar yAxisId="r" dataKey="shortages" fill="var(--risk)" fillOpacity={0.7} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={288} />}
        </Panel>
      </div>

      <Panel title={t('Action log')} subtitle="DEMO.HEALTHCARE.HC_ACTIONS" delay={240}>
        {data?.actions?.length ? (
          <ul className="space-y-1 text-sm">
            {data.actions.map((a) => (
              <li key={a.id} className="grid grid-cols-[8.5rem_10rem_1fr_5rem_6rem_6rem] gap-3">
                <span className="font-mono text-xs text-muted-foreground">{a.ts}</span>
                <span className="font-medium">{t(a.type)}</span>
                <span className="truncate">{a.city} · {a.dept ? t(a.dept) : a.supply ? t(a.supply) : ''}</span>
                <span className="text-right tabular">{num(a.qty)}</span>
                <span className="text-right tabular">{money(a.cost)}</span>
                <span className="text-right text-xs text-primary">{t(a.status)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t('No actions yet — approve something from the queue above.')}</p>}
      </Panel>
    </Page>
  );
}
