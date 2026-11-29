'use client';

import { CHART_THEME, ChartTooltip } from '@/components/chart-utils';
import { Failed, Hero, Loading, Page, Panel, Segmented, Select, lineTypeOptions, money, num, pct, plantOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, Cell, LabelList } from 'recharts';

type Data = {
  lines: { line_id: number; line_name: string; plant_code: string; line_type: string; availability: number; performance: number; quality: number; oee: number; good: number; scrap_rate: number; downtime_h: number; output_value: number }[];
  trend: { d: string; oee: number; availability: number; scrap_rate: number; good: number }[];
  families: { family: string; good: number; scrap: number; scrap_cost: number; scrap_rate: number; output_value: number }[];
  topScrap: { material: string; material_name: string; line_name: string; scrap: number; scrap_cost: number; scrap_rate: number }[];
  iot: { line_id: number; line_name: string; plant_code: string; vib: number; defect_rate: number; rejected: number; lots: number }[];
  grain: string;
};

const oeeColor = (v: number) => (v < 0.7 ? 'var(--chart-3)' : v < 0.8 ? 'var(--chart-4)' : 'var(--chart-2)');

export function ProductionView() {
  const [plant, setPlant] = useUrlParam('plant', 'ALL');
  const [type, setType] = useUrlParam('type', 'ALL');
  const [days, setDays] = useUrlParam('days', '30');
  const { data, error, isPending } = useApi<Data>(`/api/production?plant=${plant}&type=${encodeURIComponent(type)}&days=${days}`);
  const worst = data?.lines[0];
  const best = data?.lines[data.lines.length - 1];

  return (
    <Page>
      <Hero
        eyebrow={t('Production · SAP PP confirmations + QM + IoT')}
        title={t('Where are we losing OEE?')}
        lede={worst ? t('{w} is the weakest line at {o} OEE; {b} leads at {ob}. Click a line bar to drill into its plant.', { w: worst.line_name, o: pct(worst.oee), b: best?.line_name ?? '', ob: pct(best?.oee) }) : t('Loading…')}
        actions={
          <>
            <Select label={t('Plant')} value={plant} onChange={setPlant} options={plantOptions()} />
            <Select label={t('Line type')} value={type} onChange={setType} options={lineTypeOptions()} />
            <Segmented label={t('Period')} value={days} onChange={setDays} options={[{ value: '30', label: t('30d') }, { value: '90', label: t('90d') }, { value: '365', label: t('1y') }]} />
          </>
        }
      />
      {error ? (
        <Failed error={error} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
            <Panel title={t('OEE by line')} subtitle={t('Availability × Performance × Quality · target 85% · sorted worst first')} delay={60}>
              {isPending || !data ? <Loading h={360} /> : (
                <div className="space-y-2.5">
                  {data.lines.map((l) => (
                    <button key={l.line_id} type="button" onClick={() => setPlant(l.plant_code)} className="grid w-full grid-cols-[minmax(0,11rem)_1fr_3.5rem] items-center gap-3 rounded-md px-1 py-0.5 text-left text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="truncate" title={l.line_name}>{l.line_name}</span>
                      <span className="relative h-5 overflow-hidden rounded bg-secondary">
                        <span className="absolute inset-y-0 left-0 rounded" style={{ width: `${l.oee * 100}%`, background: oeeColor(l.oee) }} />
                        <span className="absolute inset-y-0 w-px bg-foreground/60" style={{ left: '85%' }} />
                        <span className="absolute inset-0 flex items-center gap-2 px-2 text-[10px] font-medium text-foreground/80">
                          A {pct(l.availability, 0)} · P {pct(l.performance, 0)} · Q {pct(l.quality, 0)}
                        </span>
                      </span>
                      <span className="text-right font-semibold tabular">{pct(l.oee, 1)}</span>
                    </button>
                  ))}
                </div>
              )}
            </Panel>
            <Panel title={t('OEE and availability trend')} subtitle={data ? t('{g} · Sundays excluded', { g: data.grain === 'week' ? t('Weekly') : t('Daily') }) : ''} delay={100}>
              {isPending || !data ? <Loading h={360} /> : (
                <div className="h-[360px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="d" tickFormatter={shortDate} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={40} />
                      <YAxis domain={[0.5, 1]} tickFormatter={(v) => pct(v, 0)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={44} />
                      <Tooltip content={<ChartTooltip />} labelFormatter={(l) => shortDate(String(l))} formatter={(v) => pct(Number(v))} />
                      <ReferenceLine y={0.85} stroke="var(--chart-axis)" strokeDasharray="4 4" label={{ value: t('Target 85%'), fill: 'var(--chart-axis)', fontSize: 10, position: 'insideTopRight' }} />
                      <Line type="monotone" dataKey="availability" name={t('Availability')} stroke="var(--chart-2)" dot={false} strokeWidth={1.5} />
                      <Line type="monotone" dataKey="oee" name="OEE" stroke="var(--chart-1)" dot={false} strokeWidth={2.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel title={t('Scrap cost by product family')} subtitle={t('Scrap at standard cost (SAP)')} delay={140}>
              {isPending || !data ? <Loading /> : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.families} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                      <XAxis type="number" hide />
                      <YAxis type="category" dataKey="family" tickFormatter={(v) => t(v)} tick={CHART_THEME.tick} width={120} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} formatter={(v) => money(Number(v))} />
                      <Bar dataKey="scrap_cost" name={t('Scrap cost')} fill="var(--chart-3)" radius={[0, 4, 4, 0]}>
                        <LabelList dataKey="scrap_cost" position="right" formatter={(v: unknown) => money(Number(v))} style={{ fill: 'var(--chart-axis)', fontSize: 11 }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Unplanned downtime by line')} subtitle={t('Hours in the period')} delay={180}>
              {isPending || !data ? <Loading /> : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[...data.lines].sort((a, b) => b.downtime_h - a.downtime_h).slice(0, 8)} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                      <XAxis type="number" hide />
                      <YAxis type="category" dataKey="line_name" tick={CHART_THEME.tick} width={150} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} formatter={(v) => `${num(Number(v))} h`} />
                      <Bar dataKey="downtime_h" name={t('Downtime (h)')} radius={[0, 4, 4, 0]}>
                        {[...data.lines].sort((a, b) => b.downtime_h - a.downtime_h).slice(0, 8).map((l, i) => <Cell key={l.line_id} fill={i === 0 ? 'var(--chart-3)' : 'var(--chart-4)'} />)}
                        <LabelList dataKey="downtime_h" position="right" formatter={(v: unknown) => num(Number(v))} style={{ fill: 'var(--chart-axis)', fontSize: 11 }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Vibration vs defect rate')} subtitle={t('Last 14 days per line · IoT (x) joined to SAP QM inspection lots (y)')} delay={220}>
              {isPending || !data ? <Loading /> : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} />
                      <XAxis type="number" dataKey="vib" name={t('Avg vibration (mm/s)')} tick={CHART_THEME.tick} axisLine={false} tickLine={false} unit=" mm/s" />
                      <YAxis type="number" dataKey="defect_rate" name={t('Defect rate')} tickFormatter={(v) => pct(v, 1)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={48} />
                      <ZAxis type="number" dataKey="lots" range={[60, 220]} />
                      <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ payload }) => {
                        const r = payload?.[0]?.payload as Data['iot'][number] | undefined;
                        return r ? <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow"><p className="font-semibold">{r.line_name}</p><p>{t('Vibration')}: {r.vib} mm/s</p><p>{t('Defect rate')}: {pct(r.defect_rate, 2)}</p><p>{t('Rejected lots')}: {r.rejected}/{r.lots}</p></div> : null;
                      }} />
                      <Scatter data={data.iot} fill="var(--chart-1)">
                        {data.iot.map((r) => <Cell key={r.line_id} fill={r.defect_rate > 0.025 ? 'var(--chart-3)' : r.vib > 2.8 ? 'var(--chart-4)' : 'var(--chart-2)'} />)}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <Panel title={t('Top 10 materials by scrap cost')} subtitle={t('SAP material master (MARA) × confirmations (AFRU)')} delay={260}>
            {isPending || !data ? <Loading h={200} /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr><th className="py-2 pr-3 font-medium">{t('Material')}</th><th className="pr-3 font-medium">{t('Description')}</th><th className="pr-3 font-medium">{t('Line')}</th><th className="pr-3 text-right font-medium">{t('Scrap qty')}</th><th className="pr-3 text-right font-medium">{t('Scrap rate')}</th><th className="text-right font-medium">{t('Scrap cost')}</th></tr>
                  </thead>
                  <tbody>
                    {data.topScrap.map((m) => (
                      <tr key={m.material + m.line_name} className="border-t">
                        <td className="py-2 pr-3 font-mono text-xs">{m.material}</td>
                        <td className="pr-3">{m.material_name}</td>
                        <td className="pr-3 text-muted-foreground">{m.line_name}</td>
                        <td className="pr-3 text-right tabular">{num(m.scrap)}</td>
                        <td className={cn('pr-3 text-right tabular', m.scrap_rate > 0.025 && 'font-semibold text-risk')}>{pct(m.scrap_rate, 2)}</td>
                        <td className="text-right font-semibold tabular">{money(m.scrap_cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          {data && <p className="pb-4 text-xs text-muted-foreground">{t('Good output in the period: {g} units · {v} at sales price.', { g: num(data.lines.reduce((s, l) => s + l.good, 0)), v: money(data.lines.reduce((s, l) => s + l.output_value, 0)) })}</p>}
        </>
      )}
    </Page>
  );
}
