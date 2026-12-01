'use client';

import { Failed, Hero, Loading, Page, Panel, Segmented, Select, categoryColor, money, num, pct, shortDate, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Gauge, Megaphone, Server, Wallet } from 'lucide-react';
import { useState } from 'react';

type Data = {
  actions: { id: string; created: string; type: string; target: string; details: string; impact: number; status: string; created_by: string }[];
  capacity: { region: string; service: string; capacity: number; required: number; util: number; peak_date: string; peak_orders: number; recommendation: string; extra_nodes: number }[];
  budget: { channel: string; country: string; current_spend: number; new_spend: number; ltv: number; cac: number; roas: number; recommendation: string }[];
  health: { platform: string; version: string; sessions: number; checkouts: number; errors: number; error_pct: number; avg_latency: number; p95_latency: number }[];
  campaigns: { id: number; name: string; category: string; type: string; start_date: string; end_date: string; discount: number; traffic_lift: number; conv_lift: number }[];
  categories: { name: string; elasticity: number; margin: number; orders7: number; rev7: number; gm7: number }[];
};

const CHANNELS = ['Push', 'Email', 'Paid Social', 'Push + Email'];
const TYPE_LABEL: Record<string, string> = { LAUNCH_CAMPAIGN: 'Campaign', SCALE_SERVICE: 'Scale service', SCALE_CAPACITY: 'Capacity plan', BUDGET_SHIFT: 'Budget shift' };
const recCls = (r: string) => (r.startsWith('URGENT') || r === 'CUT' ? 'bg-risk/15 text-risk' : r.startsWith('SOON') ? 'bg-warning/15 text-warning' : r === 'SCALE UP' ? 'bg-success/15 text-success' : 'bg-secondary text-muted-foreground');

function useAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const r = await fetch('/api/operations/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Failed');
      return j as { created: number };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/api/operations'] }),
  });
}

function CampaignBuilder({ data }: { data: Data }) {
  const [category, setCategory] = useState(data.categories[0]?.name ?? 'Fashion');
  const [channel, setChannel] = useState(CHANNELS[0]);
  const [disc, setDisc] = useState(20);
  const act = useAction();
  const cat = data.categories.find((c) => c.name === category);
  const e = cat?.elasticity ?? -1.4;
  // Same model as the server estimate: price × (1 − d), orders × (1 + |e|·d), +5% traffic from the send; cost per item unchanged.
  const d = disc / 100;
  const m = cat?.margin ?? 0.35;
  const k = (1 + Math.abs(e) * d) * 1.05;
  const base = { orders: cat?.orders7 ?? 0, revenue: cat?.rev7 ?? 0, profit: (cat?.rev7 ?? 0) * m };
  const sim = { orders: base.orders * k, revenue: base.revenue * (1 - d) * k, profit: base.revenue * (1 - d) * k * (d > 0 ? (m - d) / (1 - d) : m) };
  const rows3 = [
    { label: t('Total sales (orders)'), b: base.orders, s: sim.orders, f: (v: number) => num(v) },
    { label: t('Revenue'), b: base.revenue, s: sim.revenue, f: (v: number) => money(v) },
    { label: t('Gross profit'), b: base.profit, s: sim.profit, f: (v: number) => money(v) },
  ];
  const breakEven = Math.abs(e) > 0 ? 1 - m : null;
  return (
    <Panel title={t('Launch a category campaign')} subtitle={t('Writes a row to SHOP_ACTIONS; the server estimates the 7-day gross-margin impact from the last 7 days of category revenue')} action={<Megaphone className="h-4 w-4 text-signal" />}>
      <div className="space-y-4">
        <Select label={t('Category')} value={category} onChange={setCategory} options={data.categories.map((c) => ({ value: c.name, label: t(c.name) }))} />
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t('Channel')}</p>
          <Segmented label={t('Channel')} value={channel} onChange={setChannel} options={CHANNELS.map((c) => ({ value: c, label: t(c) }))} />
        </div>
        <label className="block">
          <span className="flex justify-between text-sm"><span className="font-medium">{t('Discount')}</span><span className="font-display font-semibold tabular text-highlight">{disc}% · {t('orders {o}', { o: pct((Math.abs(e) * disc) / 100, 0, true) })}</span></span>
          <input type="range" min={0} max={40} step={5} value={disc} onChange={(ev) => setDisc(Number(ev.target.value))} className="mt-2 w-full accent-[var(--primary)]" />
          <span className="text-xs text-muted-foreground">{t('Price elasticity {e}', { e: e.toFixed(2) })}</span>
        </label>
        <div className="rounded-xl border bg-secondary/40 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t('7-day impact vs last 7 days')}</p>
          <div className="grid grid-cols-3 gap-3">
            {rows3.map((r) => {
              const delta = r.b ? r.s / r.b - 1 : 0;
              const abs = r.s - r.b;
              return (
                <div key={r.label} className="min-w-0">
                  <p className="truncate text-xs text-muted-foreground">{r.label}</p>
                  <p className="font-display text-xl font-semibold tabular">{r.f(r.s)}</p>
                  <p className={cn('text-xs font-semibold tabular', Math.abs(delta) < 0.0005 ? 'text-muted-foreground' : delta >= 0 ? 'text-success' : 'text-risk')}>
                    {pct(delta, 1, true)} · {abs >= 0 ? '+' : '−'}{r.f(Math.abs(abs))}
                  </p>
                  <p className="text-[10px] text-muted-foreground tabular">{t('baseline')} {r.f(r.b)}</p>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {t('Gross margin {m} → {n}', { m: pct(m, 0), n: pct(d > 0 ? (m - d) / (1 - d) : m, 0) })}
            {breakEven != null && sim.profit < base.profit ? ` · ${t('profit falls: the order lift does not cover the price cut')}` : ''}
          </p>
        </div>
        <Button className="w-full" disabled={act.isPending} onClick={() => act.mutate({ type: 'LAUNCH_CAMPAIGN', category, discountPct: disc, channel })}>
          <Megaphone className="h-4 w-4" /> {act.isPending ? t('Queuing…') : t('Launch campaign for 7 days')}
        </Button>
        {act.data && <p className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" />{act.data.created ? t('Campaign queued — see the action log') : t('Already queued in the last 24 hours')}</p>}
        {act.error && <p className="text-xs text-risk">{(act.error as Error).message}</p>}
      </div>
    </Panel>
  );
}

function LiveServices() {
  const { feed } = useLive();
  const act = useAction();
  const [done, setDone] = useState<Set<number>>(new Set());
  const hot = (feed?.services ?? []).filter((s) => s.alert || s.util >= 75).slice(0, 6);
  return (
    <Panel title={t('Services needing attention')} subtitle={t('From the live service snapshot · alerts or ≥ 75% of capacity')} action={<Server className="h-4 w-4 text-muted-foreground" />}>
      {hot.length ? (
        <ul className="space-y-2">
          {hot.map((s) => (
            <li key={s.service_id} className={cn('flex items-center justify-between gap-3 rounded-lg border p-3', s.alert && 'border-risk/50 bg-risk/5')}>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{t(s.service)} · {t(s.region)}</p>
                <p className="truncate text-xs text-muted-foreground">{s.util}% {t('capacity')} · p95 {s.latency} ms · {t('errors')} {s.errors}%{s.alert ? ` · ${t(s.alert)}` : ''}</p>
              </div>
              <Button size="sm" variant={s.alert ? 'default' : 'outline'} disabled={done.has(s.service_id) || act.isPending}
                onClick={() => act.mutate({ type: 'SCALE_SERVICE', serviceId: s.service_id }, { onSuccess: () => setDone(new Set(done).add(s.service_id)) })}>
                {done.has(s.service_id) ? <><CheckCircle2 className="h-4 w-4" /> {t('Queued')}</> : t('Scale out')}
              </Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{feed ? t('All services below 75% capacity.') : t('Connecting to the stream…')}</p>}
      {act.error && <p className="mt-2 text-xs text-risk">{(act.error as Error).message}</p>}
    </Panel>
  );
}

function CapacityPlan({ data }: { data: Data }) {
  const act = useAction();
  const need = data.capacity.filter((c) => c.extra_nodes > 0);
  const [sel, setSel] = useState<Set<string>>(new Set(data.capacity.filter((c) => c.recommendation.startsWith('URGENT')).map((c) => `${c.region}|${c.service}`)));
  const toggle = (k: string) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const peak = data.capacity[0]?.peak_date;
  return (
    <Panel title={t('Checkout capacity plan')} subtitle={t('ML forecast peak day in the next 30 days (+15% safety) vs current capacity · {d}', { d: peak ? shortDate(peak) : '—' })} action={<Gauge className="h-4 w-4 text-muted-foreground" />}>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground"><tr>
          <th className="w-6" />{['Region', 'Service', 'Peak load', 'Extra nodes', 'Recommendation'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i === 2 || i === 3 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
        </tr></thead>
        <tbody>
          {data.capacity.map((c) => {
            const k = `${c.region}|${c.service}`;
            return (
              <tr key={k} className="border-t">
                <td><input type="checkbox" aria-label={`${c.region} ${c.service}`} disabled={!c.extra_nodes} checked={sel.has(k)} onChange={() => toggle(k)} className="accent-[var(--primary)]" /></td>
                <td className="py-1.5 pr-2">{t(c.region)}</td>
                <td className="pr-2">{t(c.service)}</td>
                <td className="text-right font-semibold tabular">
                  <div className="ml-auto flex w-28 items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${Math.min(100, c.util)}%`, background: c.util >= 100 ? 'var(--risk)' : c.util >= 80 ? 'var(--warning)' : 'var(--success)' }} /></div>
                    <span className="w-10 text-right">{Math.round(c.util)}%</span>
                  </div>
                </td>
                <td className="text-right tabular">{c.extra_nodes ? `+${c.extra_nodes}` : '—'}</td>
                <td className="pl-3"><span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', recCls(c.recommendation))}>{t(c.recommendation)}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{t('{n} of {m} services selected', { n: sel.size, m: need.length })}</p>
        <Button size="sm" disabled={!sel.size || act.isPending} onClick={() => act.mutate({ type: 'APPLY_CAPACITY_PLAN', items: Array.from(sel).map((k) => { const [region, service] = k.split('|'); return { region, service }; }) })}>
          {act.isPending ? t('Queuing…') : t('Approve scale-up')}
        </Button>
      </div>
      {act.data && <p className="mt-2 flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" />{t('{n} scale-ups queued', { n: act.data.created })}</p>}
      {act.error && <p className="mt-2 text-xs text-risk">{(act.error as Error).message}</p>}
    </Panel>
  );
}

function BudgetPlan({ data }: { data: Data }) {
  const act = useAction();
  const rows = data.budget.filter((b) => b.recommendation !== 'MAINTAIN');
  const [sel, setSel] = useState<Set<string>>(new Set(rows.map((b) => `${b.channel}|${b.country}`)));
  const toggle = (k: string) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const cur = data.budget.reduce((s, b) => s + b.current_spend, 0);
  const nw = data.budget.reduce((s, b) => s + b.new_spend, 0);
  return (
    <Panel title={t('Marketing budget plan')} subtitle={t('Predicted 180-day LTV × 35% margin vs CAC per paid channel × market · daily spend {c} → {n}', { c: money(cur), n: money(nw) })} action={<Wallet className="h-4 w-4 text-muted-foreground" />}>
      <div className="max-h-[360px] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr>
            <th className="w-6" />{['Channel', 'Market', 'Margin ROAS', 'Daily spend', 'Action'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i === 2 || i === 3 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((b) => {
              const k = `${b.channel}|${b.country}`;
              return (
                <tr key={k} className="border-t">
                  <td><input type="checkbox" aria-label={`${b.channel} ${b.country}`} checked={sel.has(k)} onChange={() => toggle(k)} className="accent-[var(--primary)]" /></td>
                  <td className="py-1.5 pr-2">{t(b.channel)}</td>
                  <td className="pr-2">{b.country}</td>
                  <td className={cn('text-right font-semibold tabular', b.roas >= 1 ? 'text-success' : 'text-risk')}>{pct(b.roas, 0)}</td>
                  <td className="whitespace-nowrap text-right text-xs tabular">{money(b.current_spend)} → <span className="font-semibold">{money(b.new_spend)}</span></td>
                  <td className="pl-3"><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', recCls(b.recommendation))}>{t(b.recommendation)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{t('{n} of {m} changes selected', { n: sel.size, m: rows.length })}</p>
        <Button size="sm" disabled={!sel.size || act.isPending} onClick={() => act.mutate({ type: 'BUDGET_SHIFT', items: Array.from(sel).map((k) => { const [channel, country] = k.split('|'); return { channel, country }; }) })}>
          {act.isPending ? t('Queuing…') : t('Apply budget plan')}
        </Button>
      </div>
      {act.data && <p className="mt-2 flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" />{t('{n} budget changes queued', { n: act.data.created })}</p>}
      {act.error && <p className="mt-2 text-xs text-risk">{(act.error as Error).message}</p>}
    </Panel>
  );
}

export function Operations() {
  const { data, error, isPending } = useApi<Data>('/api/operations');
  return (
    <Page>
      <Hero
        eyebrow={t('Operations · act on what the data says')}
        title={t('Launch campaigns, scale checkout, move budget')}
        lede={t('Every action from the app — campaigns, service scale-outs, the forecast-driven capacity plan and LTV-driven budget shifts — is written back to Snowflake with its expected impact, so the team and CoWork see one shared log.')}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={480} /> : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <CampaignBuilder data={data} />
            <LiveServices />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <CapacityPlan data={data} />
            <BudgetPlan data={data} />
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <Panel className="lg:col-span-2" title={t('Action log')} subtitle={t('SHOP_ACTIONS · newest first')}>
              {data.actions.length ? (
                <div className="max-h-[440px] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr>
                      {['When', 'Type', 'Target', 'Details', 'Expected impact', 'Status'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i === 4 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
                    </tr></thead>
                    <tbody>
                      {data.actions.map((a) => (
                        <tr key={a.id} className="border-t align-top">
                          <td className="whitespace-nowrap py-2 pr-2 text-xs tabular text-muted-foreground">{a.created.slice(5)}</td>
                          <td className="whitespace-nowrap pr-2 text-xs font-semibold">{t(TYPE_LABEL[a.type] ?? a.type)}</td>
                          <td className="whitespace-nowrap pr-2 text-xs">{a.target}</td>
                          <td className="pr-2 text-xs text-muted-foreground">{a.details}</td>
                          <td className={cn('whitespace-nowrap text-right text-xs font-semibold tabular', a.impact >= 0 ? 'text-success' : 'text-risk')}>{a.impact >= 0 ? '+' : ''}{money(a.impact)}</td>
                          <td className="pl-2"><span className="rounded-full bg-flow/15 px-2 py-0.5 text-[10px] font-semibold text-flow">{t(a.status)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-muted-foreground">{t('No actions yet — launch a campaign, scale a service, approve the capacity plan or apply the budget plan.')}</p>}
            </Panel>
            <Panel title={t('Campaign calendar')} subtitle={t('Recent and upcoming campaigns with their lift')} action={<CalendarDays className="h-4 w-4 text-muted-foreground" />}>
              <ul className="max-h-[440px] space-y-2 overflow-auto">
                {data.campaigns.map((c) => (
                  <li key={c.id} className="rounded-lg border p-2.5">
                    <p className="flex items-center gap-2 text-sm font-semibold"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: categoryColor(c.category) }} />{t(c.name)}</p>
                    <p className="text-xs text-muted-foreground">{t(c.category)} · {t(c.type)} · {shortDate(c.start_date)} – {shortDate(c.end_date)}</p>
                    <p className="mt-1 text-xs tabular">{t('Discount')} {pct(c.discount, 0)} · {t('Traffic')} <span className="font-semibold text-success">{pct(c.traffic_lift, 0, true)}</span> · {t('Conversion')} <span className="font-semibold text-success">{pct(c.conv_lift, 0, true)}</span></p>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <Panel title={t('Checkout health by app version')} subtitle={t('Last 7 days of clickstream · checkout error rate and latency')}>
            <div className="grid gap-3 sm:grid-cols-3">
              {data.health.map((h) => (
                <div key={`${h.platform}-${h.version}`} className={cn('rounded-xl border p-4', h.error_pct >= 5 && 'border-risk/50 bg-risk/5')}>
                  <p className="font-display font-semibold">{h.platform} <span className="text-xs font-normal text-muted-foreground">{h.version}</span></p>
                  <p className={cn('mt-2 font-display text-3xl font-semibold tabular', h.error_pct >= 5 ? 'text-risk' : '')}>{h.error_pct}%</p>
                  <p className="text-xs text-muted-foreground">{t('checkout error rate · {e} of {c} checkouts', { e: h.errors, c: h.checkouts })}</p>
                  <p className="mt-2 text-xs tabular">{t('avg {a} ms · p95 {p} ms', { a: h.avg_latency, p: h.p95_latency })}</p>
                </div>
              ))}
            </div>
          </Panel>
        </>
      )}
    </Page>
  );
}
