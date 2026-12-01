'use client';

import { CHART_THEME } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, money, num, pct, shortDate, titleColor, useApi } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FlaskConical, Rocket } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Res = { id: number; variant: string; users: number; d1: number; d7: number; payer_conv: number; arpu_d7: number; ad_arpdau: number; tutorial: number; primary_rate: number; lift: number | null; z: number | null; p: number | null; verdict: string };
type Exp = { id: number; name: string; title: string; hypothesis: string; metric: string; control: string; treatment: string; start_date: string; end_date: string | null; status: string };
type Data = { results: Res[]; experiments: Exp[]; enrollment: { id: number; d: string; control: number; treatment: number }[] };

const TIP = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };

function verdictCls(v: string) {
  return v === 'Treatment wins' ? 'bg-success/15 text-success' : v === 'Control wins' || v === 'Treatment loses' ? 'bg-risk/15 text-risk' : 'bg-secondary text-muted-foreground';
}

export function Experiments() {
  const { data, error, isPending } = useApi<Data>('/api/experiments');
  const [sel, setSel] = useUrlParam('exp', '1');
  const qc = useQueryClient();
  const ship = useMutation({
    mutationFn: async (e: Exp) => {
      const r = await fetch('/api/liveops/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'SHIP_AB_WINNER', experimentId: e.id }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Failed');
      return j;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/api/liveops'] }),
  });

  const exp = data?.experiments.find((e) => String(e.id) === sel) ?? data?.experiments[0];
  const res = (data?.results ?? []).filter((r) => r.id === exp?.id);
  const ctrl = res.find((r) => r.variant === 'Control');
  const trt = res.find((r) => r.variant === 'Treatment');
  const enroll = (data?.enrollment ?? []).filter((e) => e.id === exp?.id);
  const metrics = ctrl && trt ? [
    { k: t('D1 retention'), c: ctrl.d1, tr: trt.d1 },
    { k: t('D7 retention'), c: ctrl.d7, tr: trt.d7 },
    { k: t('Payer conv. D7'), c: ctrl.payer_conv, tr: trt.payer_conv },
    { k: t('Tutorial completion'), c: ctrl.tutorial, tr: trt.tutorial },
  ] : [];

  return (
    <Page>
      <Hero
        eyebrow={t('A/B Tests · experiment results computed in SQL')}
        title={t('Which changes actually move retention and revenue?')}
        lede={t('Variant assignment, conversions and a two-proportion z-test run directly on the player table — every product decision backed by statistics, not opinions.')}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={480} /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.experiments.map((e) => {
              const tr2 = data.results.find((r) => r.id === e.id && r.variant === 'Treatment');
              return (
                <button key={e.id} type="button" onClick={() => setSel(String(e.id))}
                  className={cn('rise rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/60', exp?.id === e.id && 'border-primary ring-1 ring-primary/40')}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="h-2 w-2 rounded-full" style={{ background: titleColor(e.title) }} />{e.title}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', e.status === 'Running' ? 'bg-flow/15 text-flow' : 'bg-secondary text-muted-foreground')}>{t(e.status)}</span>
                  </div>
                  <p className="mt-2 font-display font-semibold">{t(e.name)}</p>
                  <div className="mt-3 flex items-baseline justify-between">
                    <span className={cn('font-display text-2xl font-semibold tabular', (tr2?.lift ?? 0) >= 0 ? 'text-success' : 'text-risk')}>{pct(tr2?.lift, 1, true)}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', verdictCls(tr2?.verdict ?? ''))}>{t(tr2?.verdict ?? '—')}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{t(e.metric)} · p = {tr2?.p != null ? tr2.p.toFixed(4) : '—'}</p>
                </button>
              );
            })}
          </div>

          {exp && ctrl && trt && (
            <div className="grid gap-6 lg:grid-cols-3">
              <Panel className="lg:col-span-2" title={t(exp.name)} subtitle={t(exp.hypothesis)} action={<FlaskConical className="h-4 w-4 text-primary" />} delay={60}>
                <div className="grid gap-4 sm:grid-cols-2">
                  {[[t('Control'), exp.control, ctrl, 'var(--chart-2)'], [t('Treatment'), exp.treatment, trt, 'var(--chart-1)']].map(([l, d, r, col]) => {
                    const x = r as Res;
                    return (
                      <div key={String(l)} className="rounded-xl border p-4">
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full" style={{ background: String(col) }} />{String(l)}</p>
                        <p className="font-display font-semibold">{t(String(d))}</p>
                        <div className="mt-3 grid grid-cols-3 gap-2">
                          <Kpi label={t('Players')} value={num(x.users)} />
                          <Kpi label={t('Primary')} value={pct(x.primary_rate, 2)} />
                          <Kpi label={t('ARPU D7')} value={money(x.arpu_d7, 2)} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-5 h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="k" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis tick={CHART_THEME.tick} tickFormatter={(v) => pct(v, 0)} axisLine={false} tickLine={false} width={44} />
                      <Tooltip contentStyle={TIP} formatter={(v, n) => [pct(Number(v), 2), n === 'c' ? t('Control') : t('Treatment')]} />
                      <Legend formatter={(v) => (v === 'c' ? t('Control') : t('Treatment'))} />
                      <Bar dataKey="c" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="tr" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel title={t('Statistical readout')} subtitle={t('Two-proportion z-test on the primary metric')} delay={100}>
                <div className="space-y-4">
                  <div className={cn('rounded-xl p-4', verdictCls(trt.verdict))}>
                    <p className="text-xs font-semibold uppercase tracking-wider">{t('Verdict')}</p>
                    <p className="font-display text-2xl font-semibold">{t(trt.verdict)}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <Kpi label={t('Lift')} value={pct(trt.lift, 1, true)} />
                    <Kpi label="z" value={trt.z != null ? trt.z.toFixed(2) : '—'} />
                    <Kpi label="p" value={trt.p != null ? trt.p.toFixed(4) : '—'} />
                  </div>
                  <p className="text-xs text-muted-foreground">{t('Significant when p < 0.05. Running: {s} → {e}', { s: shortDate(exp.start_date), e: exp.end_date ? shortDate(exp.end_date) : t('ongoing') })}</p>
                  {trt.verdict === 'Treatment wins' && (
                    <Button className="w-full" disabled={ship.isPending || ship.isSuccess} onClick={() => ship.mutate(exp)}>
                      {ship.isSuccess ? <><CheckCircle2 className="h-4 w-4" /> {t('Rollout queued in Live Ops')}</> : <><Rocket className="h-4 w-4" /> {t('Ship winner to 100%')}</>}
                    </Button>
                  )}
                  {ship.error && <p className="text-xs text-risk">{(ship.error as Error).message}</p>}
                </div>
              </Panel>
            </div>
          )}

          {exp && (
            <Panel title={t('Daily enrollment by variant')} subtitle={t('New players randomly assigned 50/50 at install')} delay={140}>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={enroll} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={40} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={44} />
                    <Tooltip contentStyle={TIP} labelFormatter={(l) => shortDate(String(l))} formatter={(v, n) => [num(Number(v)), n === 'control' ? t('Control') : t('Treatment')]} />
                    <Area dataKey="control" stackId="1" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.35} />
                    <Area dataKey="treatment" stackId="1" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.35} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          )}
        </>
      )}
    </Page>
  );
}
