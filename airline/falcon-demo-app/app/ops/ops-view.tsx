'use client';

import { CHART_THEME, ChartTooltip } from '@/components/chart-utils';
import { CABIN_NAME, Failed, Hero, Kpi, Loading, Page, Panel, num, pct, shortDate, useApi } from '@/components/kit';
import { useLive } from '@/components/live-provider';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tr as t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, CheckCircle2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Ops = {
  board: { flight_no: string; direction: string; route_code: string; dest_city: string; aircraft_type: string; gate_id: string; std: string; etd: string; delay_min: number; pax_booked: number; seats: number; status: string; gate_conflict: boolean }[];
  gates: { concourse: string; gate_state: string; n: number }[];
  crew: { d: string; crew_rank: string; required: number; available: number; standby: number; sick: number; gap_before_standby: number; gap_after_standby: number; coverage_status: string }[];
  plan: { route_code: string; dest_city: string; region: string; aircraft_type: string; cabin_code: string; seats_per_day: number; forecast_daily_demand: number; forecast_load_factor: number; spill_pax_30d: number; recommended_action: string; priority: string; submitted: boolean }[];
  actions: { action_type: string; flight_no: string | null; route_code: string | null; from_value: string | null; to_value: string | null; detail: string | null; status: string; created: string }[];
  security: { hr: number; t3: number; t1: number }[];
};

const STATE_COLOR: Record<string, string> = { Occupied: 'var(--chart-1)', Assigned: 'var(--chart-2)', Free: 'var(--chart-grid)', Conflict: 'var(--risk)' };

async function post(body: unknown) {
  const r = await fetch('/api/ops/actions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? 'Action failed');
  return j;
}

export function OpsView() {
  const qc = useQueryClient();
  const { tick } = useLive();
  const q = useApi<Ops>('/api/ops', { key: [Math.floor(tick / 6)] });
  const d = q.data;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const done = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
    qc.invalidateQueries({ queryKey: ['/api/ops'] });
    qc.invalidateQueries({ queryKey: ['/api/twin'] });
    qc.invalidateQueries({ queryKey: ['/api/overview'] });
  };
  const gate = useMutation({ mutationFn: (flight_no: string) => post({ type: 'GATE', flight_no }), onSuccess: (r, f) => done(t('{f} moved from gate {a} to {b}', { f, a: r.from, b: r.to })), onError: (e) => setToast((e as Error).message) });
  const crew = useMutation({ mutationFn: (v: { date: string; rank: string }) => post({ type: 'CREW', ...v }), onSuccess: (r) => done(t('{n} standby crew called in', { n: r.called })), onError: (e) => setToast((e as Error).message) });
  const cap = useMutation({
    mutationFn: () => post({ type: 'CAPACITY', items: [...sel].map((k) => ({ route_code: k.split('|')[0], cabin_code: k.split('|')[1] })) }),
    onSuccess: (r) => { setSel(new Set()); done(t('{n} capacity actions sent to network planning', { n: r.created })); },
    onError: (e) => setToast((e as Error).message),
  });

  const conflicts = d?.board.filter((b) => b.gate_conflict).length ?? 0;
  const delayed = d?.board.filter((b) => b.delay_min >= 15).length ?? 0;
  const concourses = d ? [...new Set(d.gates.map((g) => g.concourse))] : [];
  const gateRows = concourses.map((c) => {
    const row: Record<string, string | number> = { c: t('Concourse {c}', { c }) };
    for (const g of d!.gates.filter((x) => x.concourse === c)) row[g.gate_state] = g.n;
    return row;
  });
  const crewDays = d ? [...new Set(d.crew.map((c) => c.d))] : [];
  const crewChart = crewDays.map((day) => {
    const row: Record<string, string | number> = { d: day };
    for (const c of d!.crew.filter((x) => x.d === day)) row[c.crew_rank] = c.gap_after_standby;
    return row;
  });
  const crewIssues = d?.crew.filter((c) => c.coverage_status !== 'Covered').slice(0, 8) ?? [];

  return (
    <Page>
      <Hero
        eyebrow={t('Hub operations')}
        title={t('What needs action at DXB right now?')}
        lede={t('Gate conflicts and delays on the next 8 hours of the flight board, crew coverage for the next two weeks and forecast-driven capacity changes — each one a click away.')}
      />
      {q.error && <Failed error={q.error} />}

      <Panel bodyClassName="grid grid-cols-2 gap-6 md:grid-cols-4">
        <Kpi label={t('Flights next 8 h')} value={num(d?.board.length)} />
        <Kpi label={t('Gate conflicts')} value={<span className={conflicts ? 'text-risk' : 'text-success'}>{num(conflicts)}</span>} hint={t('two flights on one gate within 50 min')} />
        <Kpi label={t('Delayed ≥ 15 min')} value={num(delayed)} />
        <Kpi label={t('Crew days needing standby')} value={num(crewIssues.length)} hint={t('next 14 days')} />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.7fr_1fr]">
        <Panel title={t('DXB flight board · next 8 hours')} subtitle={t('Conflicts first. Reassign moves the flight to the nearest free compatible gate and updates the twin.')} bodyClassName="max-h-[520px] overflow-auto p-0">
          {d ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">{t('Flight')}</TableHead><TableHead>{t('Route')}</TableHead><TableHead>{t('Gate')}</TableHead>
                  <TableHead>{t('Sched')}</TableHead><TableHead>{t('Est')}</TableHead><TableHead>{t('Status')}</TableHead>
                  <TableHead className="text-right">{t('Pax')}</TableHead><TableHead className="pr-5 text-right">{t('Action')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.board.map((b) => (
                  <TableRow key={b.flight_no} className={cn(b.gate_conflict && 'bg-risk/5')}>
                    <TableCell className="pl-5 font-semibold tabular">{b.flight_no}<span className="ml-1 text-[10px] text-muted-foreground">{b.direction === 'DEP' ? t('DEP') : t('ARR')}</span></TableCell>
                    <TableCell className="text-xs">{b.route_code} · {t(b.dest_city)}</TableCell>
                    <TableCell className={cn('tabular font-semibold', b.gate_conflict && 'text-risk')}>{b.gate_id}</TableCell>
                    <TableCell className="tabular text-xs">{b.std}</TableCell>
                    <TableCell className={cn('tabular text-xs', b.delay_min >= 15 && 'font-semibold text-risk')}>{b.etd}{b.delay_min >= 15 ? ` (+${b.delay_min})` : ''}</TableCell>
                    <TableCell className="text-xs">{t(b.status)}</TableCell>
                    <TableCell className="text-right tabular text-xs">{num(b.pax_booked)}</TableCell>
                    <TableCell className="pr-5 text-right">
                      {b.gate_conflict ? (
                        <Button size="sm" variant="outline" disabled={gate.isPending} onClick={() => gate.mutate(b.flight_no)}>
                          <ArrowRightLeft className="mr-1 h-3.5 w-3.5" />{t('Reassign')}
                        </Button>
                      ) : <span className="text-xs text-muted-foreground">—</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <div className="p-5"><Loading h={400} /></div>}
        </Panel>

        <div className="space-y-6">
          <Panel title={t('Gate utilisation by concourse')} subtitle={t('Contact gates: occupied, assigned, free, conflict')}>
            {d ? (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={gateRows} layout="vertical" margin={{ left: 0, right: 10 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="c" tick={CHART_THEME.tick} width={100} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => t(String(v))} />
                    {['Occupied', 'Assigned', 'Conflict', 'Free'].map((s) => <Bar key={s} dataKey={s} name={s} stackId="g" fill={STATE_COLOR[s]} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <Loading h={190} />}
          </Panel>
          <Panel title={t('Security wait by hour')} subtitle={t('Average minutes, last 7 days')}>
            {d ? (
              <div className="h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={d.security} margin={{ left: 0, right: 10, top: 5 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="hr" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                    <YAxis tick={CHART_THEME.tick} width={30} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} />
                    <ReferenceLine y={25} stroke="var(--risk)" strokeDasharray="3 3" />
                    <Line dataKey="t3" name="T3" stroke="var(--chart-1)" dot={false} strokeWidth={2} />
                    <Line dataKey="t1" name="T1" stroke="var(--chart-2)" dot={false} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : <Loading h={160} />}
          </Panel>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <Panel title={t('Crew coverage · next 14 days')} subtitle={t('Surplus (+) or shortage (−) after standby, by rank')}>
          {d ? (
            <>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={crewChart} margin={{ left: 0, right: 10, top: 5 }}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="d" tick={CHART_THEME.tick} tickFormatter={shortDate} axisLine={false} tickLine={false} minTickGap={20} />
                    <YAxis tick={CHART_THEME.tick} width={40} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} />
                    <ReferenceLine y={0} stroke="var(--chart-axis)" />
                    <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => t(String(v))} />
                    <Bar dataKey="Captain" name="Captain" fill="var(--chart-1)" />
                    <Bar dataKey="First Officer" name="First Officer" fill="var(--chart-2)" />
                    <Bar dataKey="Cabin Crew" name="Cabin Crew" fill="var(--chart-4)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-3 space-y-1.5">
                {crewIssues.map((c) => (
                  <li key={`${c.d}-${c.crew_rank}`} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                    <span className={cn('h-2 w-2 rounded-full', c.coverage_status === 'Shortage' ? 'bg-risk' : 'bg-warning')} />
                    <span className="w-16 tabular text-xs">{shortDate(c.d)}</span>
                    <span className="flex-1 text-xs">{t(c.crew_rank)} · {t(c.coverage_status)} ({num(c.gap_before_standby)})</span>
                    <Button size="sm" variant="outline" disabled={crew.isPending} onClick={() => crew.mutate({ date: c.d, rank: c.crew_rank })}>
                      <UserPlus className="mr-1 h-3.5 w-3.5" />{t('Call standby')}
                    </Button>
                  </li>
                ))}
                {!crewIssues.length && <li className="text-sm text-success">{t('Every rank is covered for the next 14 days.')}</li>}
              </ul>
            </>
          ) : <Loading h={300} />}
        </Panel>

        <Panel
          title={t('Capacity plan · from the ML forecast')}
          subtitle={t('Route × cabin where forecast demand over the next 30 days is above or well below seats')}
          action={<Button size="sm" disabled={!sel.size || cap.isPending} onClick={() => cap.mutate()}>{t('Approve {n} selected', { n: sel.size })}</Button>}
          bodyClassName="max-h-[460px] overflow-auto p-0"
        >
          {d ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 pl-5" /><TableHead>{t('Route')}</TableHead><TableHead>{t('Cabin')}</TableHead>
                  <TableHead className="text-right">{t('Seats/day')}</TableHead><TableHead className="text-right">{t('Fcst demand')}</TableHead>
                  <TableHead className="text-right">{t('Fcst LF')}</TableHead><TableHead className="text-right">{t('30d spill')}</TableHead>
                  <TableHead className="pr-5">{t('Recommendation')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.plan.map((p) => {
                  const key = `${p.route_code}|${p.cabin_code}`;
                  return (
                    <TableRow key={key}>
                      <TableCell className="pl-5">
                        {p.submitted ? <CheckCircle2 className="h-4 w-4 text-success" /> : (
                          <input type="checkbox" aria-label={key} checked={sel.has(key)} onChange={(e) => {
                            const n = new Set(sel); e.target.checked ? n.add(key) : n.delete(key); setSel(n);
                          }} />
                        )}
                      </TableCell>
                      <TableCell className="text-xs"><span className="font-semibold">{p.route_code}</span> · {p.aircraft_type}</TableCell>
                      <TableCell className="text-xs">{t(CABIN_NAME[p.cabin_code])}</TableCell>
                      <TableCell className="text-right tabular text-xs">{num(p.seats_per_day)}</TableCell>
                      <TableCell className="text-right tabular text-xs">{num(p.forecast_daily_demand)}</TableCell>
                      <TableCell className={cn('text-right tabular text-xs font-semibold', p.forecast_load_factor >= 1.05 ? 'text-risk' : 'text-warning')}>{pct(p.forecast_load_factor, 0)}</TableCell>
                      <TableCell className="text-right tabular text-xs">{num(p.spill_pax_30d)}</TableCell>
                      <TableCell className="pr-5 text-xs">
                        <span className={cn('mr-1 rounded px-1.5 py-0.5 text-[10px] font-bold', p.priority === 'URGENT' ? 'bg-risk/15 text-risk' : 'bg-warning/15 text-warning')}>{t(p.priority)}</span>
                        {t(p.recommended_action)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : <div className="p-5"><Loading h={300} /></div>}
        </Panel>
      </div>

      <Panel title={t('Actions log')} subtitle={t('Written to DEMO.AIRLINE.OPS_ACTIONS')}>
        {d?.actions.length ? (
          <ul className="divide-y text-sm">
            {d.actions.map((a, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <span className="w-32 shrink-0 tabular text-xs text-muted-foreground">{a.created}</span>
                <span className="w-24 shrink-0 text-xs font-semibold">{t(a.action_type)}</span>
                <span className="min-w-0 flex-1 truncate text-xs">
                  {a.action_type === 'GATE' ? `${a.flight_no} · ${a.from_value} → ${a.to_value}` : a.action_type === 'CAPACITY' ? `${a.route_code} ${t(CABIN_NAME[a.from_value ?? ''] ?? '')} · ${t(a.to_value ?? '')} · ${a.detail}` : a.detail}
                </span>
                <span className="text-[10px] font-bold text-success">{t(a.status)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t('No actions yet — resolve a gate conflict or approve a capacity change above.')}</p>}
      </Panel>

      {toast && <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-panel px-4 py-2 text-sm text-panel-foreground shadow-lg">{toast}</div>}
    </Page>
  );
}
