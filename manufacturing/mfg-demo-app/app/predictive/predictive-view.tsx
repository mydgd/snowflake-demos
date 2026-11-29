'use client';

import { CHART_THEME, ChartTooltip } from '@/components/chart-utils';
import { Equipment3D, type Comp3D } from '@/components/equipment-3d';
import { Failed, Hero, Kpi, Loading, Page, Panel, Select, money, num, pct, shortDate, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { Button } from '@/components/ui/button';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Box, CheckCircle2, Expand, RotateCcw, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Machine = {
  equipment_id: number; equnr: string; equipment_name: string; equipment_type: string; manufacturer: string; plant_code: string; plant_name: string;
  line_name: string; device_id: string; prob: number; band: string; est_days: number; driver_1: string; driver_2: string; driver_3: string;
  shap_1: number; shap_2: number; shap_3: number; score_date: string; vib: number; temp: number; kw: number; temp_limit: number; vib_limit: number;
  last_pm: string | null; days_since_pm: number; breakdown_cost: number; breakdown_hours: number; notified: boolean;
};
type Metrics = { AUC: number; AVG_PRECISION: number; THRESHOLD: number; PRECISION: number; RECALL: number; TP: number; FP: number; TN: number; FN: number;
  FAILURES_TEST: number; FAILURES_CAUGHT_PCT: number; MEDIAN_LEAD_DAYS: number; MODEL_NAME: string; VERSION: string; TRAINED_AT: string; TRAIN_ROWS: number; TEST_ROWS: number; TRAIN_END: string };
type Data = {
  fleet: Machine[];
  metrics: Record<string, number | string> | null;
  importance: { feature: string; importance: number }[];
  history: { equipment_id: number; d: string; prob: number }[];
  failures: { equipment_id: number; d: string; text: string }[];
  components: (Comp3D & { equipment_id: number; share: number })[];
};
type Live = { equipment_id: number; temp: number; vib: number; kw: number; status: string; alert: string | null; ts: string | null; is_live: boolean };

const BAND_TONE: Record<string, string> = { High: 'bg-risk/15 text-risk', Medium: 'bg-warning/15 text-warning', Low: 'bg-success/15 text-success' };
const FEATURE_LABEL: Record<string, string> = {
  VIB_AVG: 'Vibration level', VIB_MAX: 'Vibration peaks', VIB_TREND_7D: 'Vibration rising (7d)', VIB_RATIO_TYPE: 'Vibration vs fleet',
  TEMP_AVG: 'Temperature', TEMP_MAX: 'Temperature peaks', TEMP_TREND_7D: 'Temperature rising (7d)', TEMP_LIMIT_RATIO: 'Temp near alarm limit',
  POWER_AVG: 'Power draw', STOPS: 'Micro-stops', STOPS_7D: 'Stops last 7 days', DAYS_SINCE_PM: 'Days since PM (SAP)', MACHINE_AGE_YEARS: 'Machine age',
};
const DRIVER_SENSOR: Record<string, string> = { VIB: 'Vibration', TEMP: 'Temperature', POWER: 'Power draw', STOPS: 'Micro-stops' };
const compAction = (h: number) =>
  h < 40 ? 'Replace or overhaul in the next planned stop' : h < 70 ? 'Inspect and lubricate this week' : 'No action — keep monitoring';

export function PredictiveView() {
  const [eqParam, setEq] = useUrlParam('eq', '');
  const { data, error, isPending } = useApi<Data>('/api/predictive');
  const { tick } = useLive();
  const qc = useQueryClient();
  const [selComp, setSelComp] = useState<string | null>(null);
  const [exploded, setExploded] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());

  // Default to the high-risk FANUC welder (real 3D model) when it is in the fleet
  const eqId = eqParam ? Number(eqParam) : (data?.fleet.find((f) => f.equipment_id === 7)?.equipment_id ?? data?.fleet[0]?.equipment_id ?? 5);
  const machine = data?.fleet.find((m) => m.equipment_id === eqId);
  const comps = useMemo(() => (data ? data.components.filter((c) => c.equipment_id === eqId) : []), [data, eqId]);
  const { data: live } = useApi<Live | null>(`/api/predictive/live?eq=${eqId}`, { key: [tick] });
  const hist = useMemo(() => (data ? data.history.filter((h) => h.equipment_id === eqId) : []), [data, eqId]);
  const fails = useMemo(() => (data ? data.failures.filter((f) => f.equipment_id === eqId) : []), [data, eqId]);
  const comp = comps.find((c) => c.component_id === selComp) ?? [...comps].sort((a, b) => a.health - b.health)[0];
  const m = data?.metrics as unknown as Metrics | null;
  const high = data?.fleet.filter((f) => f.band === 'High') ?? [];
  const avoided = high.reduce((s, f) => s + (f.breakdown_cost ?? 0), 0);

  const notify = useMutation({
    mutationFn: async (equnrs: string[]) => {
      const r = await fetch('/api/maintenance/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ equnrs }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Failed');
      return j as { open: number };
    },
    onSuccess: () => {
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ['/api/predictive'] });
      qc.invalidateQueries({ queryKey: ['/api/maintenance'] });
    },
  });

  const pick = (id: number) => {
    setEq(String(id));
    setSelComp(null);
    setExploded(false);
  };
  const liveValue = (driver: string) => {
    const l = live ?? (machine ? { vib: machine.vib, temp: machine.temp, kw: machine.kw } : null);
    if (!l) return '—';
    if (driver === 'VIB') return `${l.vib} mm/s`;
    if (driver === 'TEMP') return `${l.temp}°C`;
    if (driver === 'POWER') return `${l.kw} kW`;
    return t('event counter');
  };

  return (
    <Page>
      <Hero
        eyebrow={t('Predictive maintenance · XGBoost in the Snowflake Model Registry')}
        title={t('Which machine fails next — and which part?')}
        lede={m ? t('{n} machines are predicted to break down within 7 days. The model learns from IoT sensor history labelled with SAP breakdown orders; on the last 6 months it caught {c} of breakdowns with a median {l} days of warning.', { n: high.length, c: pct(m.FAILURES_CAUGHT_PCT, 0), l: num(m.MEDIAN_LEAD_DAYS) }) : t('Loading…')}
      />
      {error ? <Failed error={error} /> : isPending || !data ? <Loading h={520} /> : (
        <>
          <section className="rise grid gap-6 rounded-xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi label={t('Predicted failures · 7 days')} value={String(high.length)} hint={t('{m} medium risk', { m: data.fleet.filter((f) => f.band === 'Medium').length })} />
            <Kpi label={t('Breakdown cost avoidable')} value={money(avoided)} hint={t('avg SAP PM01 cost per machine type')} />
            <Kpi label={t('Model AUC')} value={m ? m.AUC.toFixed(3) : '—'} hint={t('test: last 6 months')} />
            <Kpi label={t('Precision at alert')} value={m ? pct(m.PRECISION, 0) : '—'} hint={m ? t('recall {r} · threshold {th}', { r: pct(m.RECALL, 0), th: m.THRESHOLD.toFixed(2) }) : ''} />
            <Kpi label={t('Breakdowns caught early')} value={m ? pct(m.FAILURES_CAUGHT_PCT, 0) : '—'} hint={m ? t('median {d} days warning', { d: num(m.MEDIAN_LEAD_DAYS) }) : ''} />
          </section>

          <div className="grid gap-6 xl:grid-cols-[1fr_1.35fr]">
            <Panel
              title={t('Fleet risk board')}
              subtitle={t('7-day breakdown probability from MFG_FAILURE_MODEL · top SHAP drivers · click to open in 3D')}
              action={
                <Button size="sm" disabled={!sel.size || notify.isPending} onClick={() => notify.mutate([...sel])}>
                  <Send className="mr-1.5 h-3.5 w-3.5" />{notify.isPending ? t('Sending…') : t('Raise PM notification ({n})', { n: sel.size })}
                </Button>
              }
              bodyClassName="p-3"
            >
              {notify.isSuccess && <p className="mb-2 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" />{t('Notifications written to PM_NOTIFICATIONS (status OUTBOUND_TO_SAP) · {n} open this week', { n: notify.data.open })}</p>}
              <ul className="max-h-[560px] space-y-1 overflow-y-auto pr-1">
                {data.fleet.map((f) => (
                  <li key={f.equnr}>
                    <div className={cn('flex items-center gap-2 rounded-lg p-2 transition-colors', f.equipment_id === eqId ? 'bg-primary/10 ring-1 ring-primary/40' : 'hover:bg-secondary')}>
                      <input type="checkbox" aria-label={t('Select {m}', { m: f.equipment_name })} disabled={f.notified} checked={sel.has(f.equnr)}
                        onChange={() => setSel((s) => { const n = new Set(s); if (n.has(f.equnr)) n.delete(f.equnr); else n.add(f.equnr); return n; })} className="h-4 w-4 shrink-0 accent-[var(--primary)]" />
                      <button type="button" onClick={() => pick(f.equipment_id)} className="min-w-0 flex-1 text-left">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">{f.equipment_name}</span>
                          <span className={cn('ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold', BAND_TONE[f.band])}>{t(f.band)}</span>
                        </span>
                        <span className="mt-1 flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded bg-secondary"><span className="block h-1.5 rounded" style={{ width: `${f.prob * 100}%`, background: f.band === 'High' ? 'var(--chart-3)' : f.band === 'Medium' ? 'var(--chart-4)' : 'var(--chart-2)' }} /></span>
                          <span className="w-10 text-right text-xs font-semibold tabular">{pct(f.prob, 0)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                          {f.notified ? <span className="font-semibold text-success">{t('Notification sent')} · </span> : null}
                          {t(f.driver_1)} · {t(f.driver_2)} · {f.line_name}
                        </span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>

            <div className="min-w-0 space-y-6">
              <Panel
                title={<span className="flex items-center gap-2"><Box className="h-4 w-4 text-primary" />{t('3D equipment explorer')}</span>}
                subtitle={machine ? `${machine.equipment_name} · EQUNR ${machine.equnr} · ${machine.device_id} · ${t(machine.equipment_type)}` : ''}
                action={
                  <div className="flex items-center gap-1.5">
                    <Select label={t('Machine')} value={String(eqId)} onChange={(v) => pick(Number(v))} options={data.fleet.map((f) => ({ value: String(f.equipment_id), label: `${f.equipment_id} · ${f.equipment_name}` }))} />
                    <button type="button" onClick={() => setExploded((v) => !v)} aria-pressed={exploded} className={cn('flex h-8 items-center gap-1 rounded-md border px-2 text-xs', exploded && 'border-primary text-primary')}><Expand className="h-3.5 w-3.5" />{t('Explode')}</button>
                    <button type="button" onClick={() => setResetKey((k) => k + 1)} className="flex h-8 items-center gap-1 rounded-md border px-2 text-xs"><RotateCcw className="h-3.5 w-3.5" />{t('Reset view')}</button>
                  </div>
                }
                bodyClassName="p-3"
              >
                <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr]">
                  <div className="h-[420px]">
                    {machine && (
                      <Equipment3D type={machine.equipment_type} components={comps} selected={comp?.component_id ?? null} onSelect={setSelComp}
                        exploded={exploded} resetKey={resetKey}
                        live={live ? { vib: live.vib, temp: live.temp, kw: live.kw, status: live.status, temp_limit: machine.temp_limit } : { vib: machine.vib, temp: machine.temp, kw: machine.kw, status: 'RUNNING', temp_limit: machine.temp_limit }} />
                    )}
                  </div>
                  <div className="min-w-0 space-y-3">
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-panel p-3 text-panel-foreground">
                      {[[t('Vibration'), `${live?.vib ?? machine?.vib ?? '—'}`, 'mm/s'], [t('Temp'), `${live?.temp ?? machine?.temp ?? '—'}`, '°C'], [t('Power'), `${live?.kw ?? machine?.kw ?? '—'}`, 'kW']].map(([k, v, u]) => (
                        <div key={k}><p className="text-[10px] text-panel-foreground/60">{k}</p><p className="font-display text-lg font-semibold tabular">{v}<span className="ml-0.5 text-[10px] text-panel-foreground/60">{u}</span></p></div>
                      ))}
                      <p className="col-span-3 text-[10px] text-panel-foreground/60">{live?.is_live ? t('Live IoT · {ts}', { ts: live.ts ?? '' }) : t('Recent IoT baseline — turn LIVE on for streaming values')}{live?.alert ? ` · ${t(live.alert)}` : ''}</p>
                    </div>
                    <ul className="space-y-1.5">
                      {comps.map((c) => (
                        <li key={c.component_id}>
                          <button type="button" onClick={() => setSelComp(c.component_id)} className={cn('w-full rounded-md p-1.5 text-left text-xs', comp?.component_id === c.component_id ? 'bg-primary/10 ring-1 ring-primary/40' : 'hover:bg-secondary')}>
                            <span className="flex items-center justify-between"><span className="font-medium">{t(c.component_name)}</span><span className={cn('font-semibold tabular', c.health < 40 ? 'text-risk' : c.health < 70 ? 'text-warning' : 'text-success')}>{c.health}</span></span>
                            <span className="mt-1 block h-1.5 overflow-hidden rounded bg-secondary"><span className="block h-1.5 rounded" style={{ width: `${c.health}%`, background: c.health < 40 ? 'var(--chart-3)' : c.health < 70 ? 'var(--chart-4)' : 'var(--chart-2)' }} /></span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {comp && machine && (
                      <div className="rounded-lg border p-3 text-xs">
                        <p className="font-display text-sm font-semibold">{t(comp.component_name)}</p>
                        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                          <dt className="text-muted-foreground">{t('Component health')}</dt><dd className="text-right font-semibold tabular">{comp.health}/100</dd>
                          <dt className="text-muted-foreground">{t('Failure probability 7d')}</dt><dd className="text-right font-semibold tabular">{pct(comp.prob, 0)}</dd>
                          <dt className="text-muted-foreground">{t('Share of machine risk')}</dt><dd className="text-right tabular">{pct(comp.share, 0)}</dd>
                          <dt className="text-muted-foreground">{t('Driving sensor')}</dt><dd className="text-right tabular">{t(DRIVER_SENSOR[comp.driver] ?? comp.driver)} · {liveValue(comp.driver)}</dd>
                          <dt className="text-muted-foreground">{t('Last PM (SAP)')}</dt><dd className="text-right tabular">{machine.last_pm ? shortDate(machine.last_pm) : '—'} ({machine.days_since_pm}{t('d')})</dd>
                        </dl>
                        <p className={cn('mt-2 rounded bg-secondary px-2 py-1 font-medium', comp.health < 40 && 'bg-risk/10 text-risk')}>{t(compAction(comp.health))}</p>
                      </div>
                    )}
                  </div>
                </div>
                <p className="px-1 pt-2 text-[11px] text-muted-foreground">{t('Drag to rotate · scroll to zoom · click a glowing hotspot · the machine shakes with its live vibration and heats with temperature')}</p>
              </Panel>

              <Panel title={t('Failure risk trend · last 60 days')} subtitle={machine ? t('Daily score for {m} · dashed = alert threshold · red = SAP breakdown order', { m: machine.equipment_name }) : ''}>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={hist} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs><linearGradient id="riskFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.45} /><stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0} /></linearGradient></defs>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis domain={[0, 1]} tickFormatter={(v) => pct(v, 0)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={44} />
                      <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} formatter={(v) => pct(Number(v), 1)} />
                      {m && <ReferenceLine y={m.THRESHOLD} stroke="var(--chart-axis)" strokeDasharray="4 4" />}
                      {fails.map((f) => <ReferenceLine key={f.d} x={f.d} stroke="var(--chart-3)" label={{ value: 'PM01', fill: 'var(--chart-3)', fontSize: 10, position: 'insideTopLeft' }} />)}
                      <Area type="monotone" dataKey="prob" name={t('Failure probability')} stroke="var(--chart-3)" strokeWidth={2} fill="url(#riskFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
            <Panel title={t('Model card')} subtitle={m ? `${m.MODEL_NAME} ${m.VERSION} · ${t('trained')} ${m.TRAINED_AT} UTC · ${num(m.TRAIN_ROWS)} ${t('train rows')} / ${num(m.TEST_ROWS)} ${t('test rows')}` : ''}>
              {m && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('Confusion matrix · test')}</p>
                    <div className="grid grid-cols-[auto_1fr_1fr] gap-1 text-center text-xs">
                      <span /><span className="text-muted-foreground">{t('Pred. fail')}</span><span className="text-muted-foreground">{t('Pred. OK')}</span>
                      <span className="pr-2 text-right text-muted-foreground">{t('Failed')}</span><span className="rounded bg-success/20 p-3 font-display text-lg font-semibold">{m.TP}</span><span className="rounded bg-risk/15 p-3 font-display text-lg font-semibold">{m.FN}</span>
                      <span className="pr-2 text-right text-muted-foreground">{t('OK')}</span><span className="rounded bg-warning/15 p-3 font-display text-lg font-semibold">{m.FP}</span><span className="rounded bg-secondary p-3 font-display text-lg font-semibold">{num(m.TN)}</span>
                    </div>
                    <p className="mt-2 text-[11px] text-muted-foreground">{t('Day-level labels: breakdown within 7 days. Average precision {ap}.', { ap: Number(m.AVG_PRECISION).toFixed(2) })}</p>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('Feature importance')}</p>
                    <ul className="space-y-1.5">
                      {data.importance.slice(0, 8).map((f) => (
                        <li key={f.feature} className="grid grid-cols-[8.5rem_1fr] items-center gap-2 text-xs">
                          <span className="truncate">{t(FEATURE_LABEL[f.feature] ?? f.feature)}</span>
                          <span className="h-2 rounded bg-secondary"><span className="block h-2 rounded bg-primary" style={{ width: `${(f.importance / (data.importance[0]?.importance || 1)) * 100}%` }} /></span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </Panel>
            <Panel title={t('Why this machine?')} subtitle={t('Top SHAP contributions from the registry EXPLAIN function')}>
              {machine && (
                <div className="space-y-3 text-sm">
                  {[[machine.driver_1, machine.shap_1], [machine.driver_2, machine.shap_2], [machine.driver_3, machine.shap_3]].map(([d, s]) => {
                    const max = Math.max(Math.abs(machine.shap_1), 0.001);
                    return (
                      <div key={String(d)} className="grid grid-cols-[11rem_1fr_3.5rem] items-center gap-2">
                        <span className="truncate">{t(String(d))}</span>
                        <span className="h-3 rounded bg-secondary"><span className="block h-3 rounded" style={{ width: `${Math.max(4, (Math.abs(Number(s)) / max) * 100)}%`, background: Number(s) >= 0 ? 'var(--chart-3)' : 'var(--chart-2)' }} /></span>
                        <span className="text-right text-xs tabular text-muted-foreground">{Number(s) >= 0 ? '+' : ''}{Number(s).toFixed(2)}</span>
                      </div>
                    );
                  })}
                  <p className="rounded-lg border p-3 text-xs text-muted-foreground">
                    {t('Probability {p} · estimated {d} days to failure · avg breakdown at this machine type costs {c} and {h} h of downtime in SAP PM.', { p: pct(machine.prob, 1), d: machine.est_days, c: money(machine.breakdown_cost), h: machine.breakdown_hours })}
                  </p>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
