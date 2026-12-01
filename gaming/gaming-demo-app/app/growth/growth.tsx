'use client';

import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, Select, money, num, pct, shortDate, titleOptions, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';

type Net = { network: string; spend: number; installs: number; cpi: number; roas_d7: number; roas_d30: number; d7: number; ctr: number };
type Ltv = { network: string; players: number; cpi: number; ltv_d7: number; ltv_d30: number; ltv_d180: number; margin: number };
type Plan = { id: number; campaign: string; network: string; title: string; country: string; current_spend: number; recommended_spend: number; installs: number; cpi: number; ltv: number; roas: number; reco: string };
type Data = {
  networks: Net[];
  ltv: Ltv[];
  daily: { d: string; network: string; spend: number; installs: number }[];
  segments: { title: string; network: string; country: string; platform: string; players: number; cpi: number; ltv: number; roas: number }[];
  plan: Plan[];
};

const TIP = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };
export const NETWORK_COLORS: Record<string, string> = {
  'Meta Ads': '#60a5fa',
  'Google UAC': '#34d399',
  'TikTok Ads': '#f472b6',
  'Unity Ads': '#a78bfa',
  AppLovin: '#fbbf24',
  Organic: '#94a3b8',
};
const recoCls = (r: string) => (r === 'SCALE UP' ? 'bg-success/15 text-success' : r === 'CUT' ? 'bg-risk/15 text-risk' : 'bg-secondary text-muted-foreground');

export function Growth() {
  const [title, setTitle] = useUrlParam('title', 'ALL');
  const { data, error, isPending } = useApi<Data>(`/api/growth?title=${title}`);
  const [metric, setMetric] = useState<'spend' | 'installs'>('spend');
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const qc = useQueryClient();

  const paid = (data?.networks ?? []).filter((n) => n.spend > 0);
  const totals = paid.reduce((s, n) => ({ spend: s.spend + n.spend, installs: s.installs + n.installs, rev: s.rev + n.roas_d30 * n.spend }), { spend: 0, installs: 0, rev: 0 });
  const ltvMap = new Map((data?.ltv ?? []).map((l) => [l.network, l]));
  const paidLtv = (data?.ltv ?? []).filter((l) => l.cpi > 0);
  const blendedLtv = paidLtv.reduce((s, l) => s + l.ltv_d180 * l.players, 0) / (paidLtv.reduce((s, l) => s + l.players, 0) || 1);

  const nets = useMemo(() => Array.from(new Set((data?.daily ?? []).map((d) => d.network))), [data]);
  const daily = useMemo(() => {
    const m = new Map<string, Record<string, number | string>>();
    for (const r of data?.daily ?? []) {
      const row = m.get(r.d) ?? { d: r.d };
      row[r.network] = r[metric];
      m.set(r.d, row);
    }
    return Array.from(m.values());
  }, [data, metric]);
  const curves = useMemo(() => [0, 7, 30, 180].map((day) => {
    const row: Record<string, number> = { day };
    for (const l of data?.ltv ?? []) row[l.network] = day === 0 ? 0 : day === 7 ? l.ltv_d7 : day === 30 ? l.ltv_d30 : l.ltv_d180;
    return row;
  }), [data]);

  const plan = data?.plan ?? [];
  const actionable = plan.filter((p) => p.reco !== 'MAINTAIN');
  const sel = picked ?? new Set(actionable.map((p) => p.id));
  const delta = actionable.filter((p) => sel.has(p.id)).reduce((s, p) => s + (p.recommended_spend - p.current_spend), 0);

  const apply = useMutation({
    mutationFn: async () => {
      const r = await fetch('/api/liveops/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'UA_BUDGET_SHIFT', campaignIds: Array.from(sel) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Failed');
      return j as { created: number };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/api/liveops'] }),
  });

  return (
    <Page>
      <Hero
        eyebrow={t('User Acquisition & LTV · ad networks, cohorts, predicted value')}
        title={t('Where should the next UA dollar go?')}
        lede={t('Ad-network spend joined with in-game revenue per install cohort: CPI, ROAS and a predicted D180 lifetime value for every network, country and platform.')}
        actions={<Select label={t('Title')} value={title} onChange={setTitle} options={titleOptions()} />}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={520} /> : (
        <>
          <Panel bodyClassName="grid grid-cols-2 gap-5 sm:grid-cols-5">
            <Kpi label={t('UA spend · to date')} value={money(totals.spend)} hint={t('paid networks')} />
            <Kpi label={t('Paid installs')} value={num(totals.installs)} />
            <Kpi label={t('Blended CPI')} value={money(totals.spend / (totals.installs || 1), 2)} />
            <Kpi label={t('ROAS D30')} value={pct(totals.rev / (totals.spend || 1), 0)} hint={t('spend-weighted')} />
            <Kpi label={t('Predicted LTV D180')} value={money(blendedLtv, 2)} hint={t('per paid install')} />
          </Panel>

          <Panel title={t('Network scorecard')} subtitle={t('Predicted D180 LTV comes from the forecasting notebook (cohort curve × multiplier)')} delay={60}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr>
                  {['Network', 'Spend', 'Installs', 'CPI', 'CTR', 'D7 ret.', 'ROAS D7', 'ROAS D30', 'LTV D180', 'LTV / CPI'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i ? 'text-right' : 'text-left')}>{t(h)}</th>)}
                </tr></thead>
                <tbody>
                  {data.networks.map((n) => {
                    const l = ltvMap.get(n.network);
                    const ratio = l && n.cpi ? l.ltv_d180 / n.cpi : null;
                    return (
                      <tr key={n.network} className="border-t">
                        <td className="py-2 font-medium"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: NETWORK_COLORS[n.network] }} />{n.network}</td>
                        <td className="text-right tabular">{money(n.spend)}</td>
                        <td className="text-right tabular">{num(n.installs)}</td>
                        <td className="text-right tabular">{money(n.cpi, 2)}</td>
                        <td className="text-right tabular">{pct(n.ctr, 2)}</td>
                        <td className="text-right tabular">{pct(n.d7)}</td>
                        <td className="text-right tabular">{pct(n.roas_d7, 0)}</td>
                        <td className="text-right tabular">{pct(n.roas_d30, 0)}</td>
                        <td className="text-right font-semibold tabular">{money(l?.ltv_d180, 2)}</td>
                        <td className={cn('text-right font-semibold tabular', ratio == null ? '' : ratio >= 1.8 ? 'text-success' : ratio < 1.2 ? 'text-risk' : 'text-warning')}>{ratio == null ? '—' : `${ratio.toFixed(2)}×`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t('LTV curves by UA source')} subtitle={t('Revenue per install: D7 and D30 observed, D180 predicted')} delay={100}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={curves} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="day" type="number" domain={[0, 180]} ticks={[0, 7, 30, 90, 180]} tick={CHART_THEME.tick} tickFormatter={(d) => `D${d}`} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => money(v)} axisLine={false} tickLine={false} width={48} />
                    <Tooltip contentStyle={TIP} labelFormatter={(d) => `D${d}`} formatter={(v, n) => [money(Number(v), 2), String(n)]} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {data.ltv.map((l) => <Line key={l.network} dataKey={l.network} stroke={NETWORK_COLORS[l.network]} strokeWidth={2} dot={{ r: 3 }} />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title={t('Predicted LTV vs CPI by segment')} subtitle={t('Each dot = title × network × country × platform. Above the line pays back within 180 days.')} delay={140}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} />
                    <XAxis type="number" dataKey="cpi" name="CPI" tick={CHART_THEME.tick} tickFormatter={(v) => `$${v}`} axisLine={false} tickLine={false} />
                    <YAxis type="number" dataKey="ltv" name="LTV" tick={CHART_THEME.tick} tickFormatter={(v) => `$${v}`} axisLine={false} tickLine={false} width={44} />
                    <ZAxis type="number" dataKey="players" range={[20, 220]} />
                    <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 4, y: 4 }]} stroke="var(--risk)" strokeDasharray="4 3" />
                    <Tooltip contentStyle={TIP} cursor={{ strokeDasharray: '3 3' }} content={({ payload }) => {
                      const p = payload?.[0]?.payload as Data['segments'][number] | undefined;
                      return p ? <div style={TIP} className="p-2 text-xs"><p className="font-semibold">{p.title} · {p.network}</p><p>{p.country} · {p.platform} · {num(p.players)} {t('players')}</p><p>CPI {money(p.cpi, 2)} · LTV {money(p.ltv, 2)} · ROAS {pct(p.roas, 0)}</p></div> : null;
                    }} />
                    {Object.keys(NETWORK_COLORS).filter((n) => n !== 'Organic').map((n) => <Scatter key={n} name={n} data={data.segments.filter((s) => s.network === n)} fill={NETWORK_COLORS[n]} fillOpacity={0.7} />)}
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          <Panel title={t('Daily UA by network · last 90 days')} delay={160} action={<Segmented label={t('Metric')} value={metric} onChange={setMetric} options={[{ value: 'spend', label: t('Spend') }, { value: 'installs', label: t('Installs') }]} />}>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={daily} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                  <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => (metric === 'spend' ? `$${formatTick(v)}` : formatTick(v))} axisLine={false} tickLine={false} width={48} />
                  <Tooltip contentStyle={TIP} labelFormatter={(l) => shortDate(String(l))} formatter={(v, n) => [metric === 'spend' ? money(Number(v)) : num(Number(v)), String(n)]} />
                  {nets.map((n) => <Area key={n} dataKey={n} stackId="1" stroke={NETWORK_COLORS[n]} fill={NETWORK_COLORS[n]} fillOpacity={0.35} />)}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel
            title={t('LTV-driven budget plan')}
            subtitle={t('Scale campaigns whose predicted D180 ROAS is high, cut the ones that will not pay back. Net change: {d} / day', { d: `${delta >= 0 ? '+' : ''}${money(delta)}` })}
            delay={180}
            action={
              <Button size="sm" disabled={!sel.size || apply.isPending || apply.isSuccess} onClick={() => apply.mutate()}>
                {apply.isSuccess ? <><CheckCircle2 className="h-4 w-4" /> {t('{n} budget changes sent to Live Ops', { n: apply.data?.created ?? 0 })}</> : <><Wallet className="h-4 w-4" /> {t('Apply {n} budget changes', { n: actionable.filter((p) => sel.has(p.id)).length })}</>}
              </Button>
            }
          >
            {apply.error && <p className="mb-2 text-xs text-risk">{(apply.error as Error).message}</p>}
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr>
                  <th className="w-8" />
                  {['Campaign', 'Action', 'Current / day', 'Recommended / day', 'CPI', 'LTV D180', 'ROAS D180'].map((h, i) => <th key={h} className={cn('py-1.5 font-medium', i > 1 ? 'text-right' : 'text-left')}>{t(h)}</th>)}
                </tr></thead>
                <tbody>
                  {plan.map((p) => (
                    <tr key={p.id} className="border-t">
                      <td>{p.reco !== 'MAINTAIN' && (
                        <input type="checkbox" aria-label={p.campaign} checked={sel.has(p.id)} onChange={() => { const n = new Set(sel); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); setPicked(n); }} className="accent-[var(--primary)]" />
                      )}</td>
                      <td className="py-1.5"><span className="mr-2 inline-block h-2 w-2 rounded-sm" style={{ background: NETWORK_COLORS[p.network] }} />{p.campaign}</td>
                      <td><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', recoCls(p.reco))}>{t(p.reco)}</span></td>
                      <td className="text-right tabular">{money(p.current_spend)}</td>
                      <td className="text-right font-semibold tabular">{money(p.recommended_spend)}</td>
                      <td className="text-right tabular">{money(p.cpi, 2)}</td>
                      <td className="text-right tabular">{money(p.ltv, 2)}</td>
                      <td className={cn('text-right font-semibold tabular', p.roas >= 1.5 ? 'text-success' : p.roas < 1 ? 'text-risk' : '')}>{pct(p.roas, 0)}</td>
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
