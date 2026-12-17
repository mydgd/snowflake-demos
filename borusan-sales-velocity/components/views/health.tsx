'use client';

import { Kpi, Panel } from '@/components/kit';
import { isoDay, useT } from '@/components/lang-provider';
import { Tip } from '@/components/views/pulse';
import { Activity, FlaskConical, TrendingDown } from 'lucide-react';
import { CHART_THEME } from '@/components/chart-utils';
import { ErrorState, getJson, Loading } from '@/components/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useQuery } from '@tanstack/react-query';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Health = {
  auc: { week: string; auc: number }[];
  gap: { month: string; pred: number; actual: number; n: number }[];
  runs: { name: string; rocAuc: number; prAuc: number; brier: number; logLoss: number }[];
};

const CUT = '2026-09-01';
const toDate = isoDay;

export function HealthView() {
  const { t, fmtNum, fmtMonth, fmtPct } = useT();
  const q = useQuery({ queryKey: ['health'], queryFn: () => getJson<Health>('/api/health'), staleTime: 10 * 60_000 });
  if (q.isPending) return <Loading className="h-96" />;
  if (q.error) return <ErrorState message={q.error.message} onRetry={() => q.refetch()} />;

  const auc = q.data.auc.filter((a) => a.auc != null && Number.isFinite(a.auc)).map((a) => ({ d: toDate(a.week), auc: a.auc }));
  const gap = q.data.gap.map((g) => ({ d: toDate(g.month), label: fmtMonth(toDate(g.month)), pred: g.pred * 100, actual: g.actual * 100 }));
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const before = avg(auc.filter((a) => a.d < CUT).map((a) => a.auc));
  const after = avg(auc.filter((a) => a.d >= CUT).map((a) => a.auc));
  const lastAuc = auc.at(-1)?.d ?? CUT;
  const firstGapAfter = gap.find((g) => g.d >= CUT)?.label;

  return (
    <div className="space-y-10">
      <div className="max-w-3xl space-y-1.5">
        <p className="text-xs font-medium uppercase tracking-wider text-primary">SOLD_7D_MONITOR · Model Registry · Experiments</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('health.title')}</h1>
        <p className="text-sm text-muted-foreground sm:text-base">{t('health.sub')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label={t('health.before')} value={before} format={(n) => fmtNum(n, 3)} icon={Activity} hint="ROC-AUC · 2025-07 → 2026-08" />
        <Kpi accent label={t('health.after')} value={after} format={(n) => fmtNum(n, 3)} icon={TrendingDown} hint="ROC-AUC · 2026-09 →" />
        <Kpi label={t('health.runs')} value={q.data.runs.length} format={(n) => fmtNum(n)} icon={FlaskConical} hint={q.data.runs[0]?.name} />
      </div>

      <Panel title={t('health.auc')} subtitle={t('health.sub')}>
          <div className="h-56" role="img" aria-label={t('health.auc')}>
            <ResponsiveContainer>
              <LineChart data={auc} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                <XAxis dataKey="d" tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={50} tickFormatter={(d) => fmtMonth(d)} />
                <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={52} domain={['dataMin - 0.005', 'dataMax + 0.005']} tickCount={5} tickFormatter={(x) => fmtNum(x, 3)} />
                <Tooltip content={<Tip fmt={(x) => fmtNum(x, 3)} />} labelFormatter={(d) => fmtMonth(String(d))} />
                <ReferenceArea x1={CUT} x2={lastAuc} fill="var(--brand-primary)" fillOpacity={0.08} />
                <ReferenceLine x={CUT} stroke="var(--brand-primary)" strokeDasharray="4 3" label={{ value: t('health.rateCut'), fill: 'var(--brand-primary)', fontSize: 11, position: 'insideTopLeft' }} />
                <Line dataKey="auc" name="ROC-AUC" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
      </Panel>

      <Panel title={t('health.gap')}>
        <div className="h-64" role="img" aria-label={t('health.gap')}>
          <ResponsiveContainer>
            <LineChart data={gap} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
              <XAxis dataKey="label" tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={30} />
              <YAxis tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={44} domain={['auto', 'auto']} tickFormatter={(x) => `${Math.round(x)}%`} />
              <Tooltip content={<Tip fmt={(x) => fmtPct(x / 100)} />} />
              {firstGapAfter && <ReferenceLine x={firstGapAfter} stroke="var(--brand-primary)" strokeDasharray="4 3" />}
              <Line dataKey="pred" name={t('health.pred')} stroke="var(--chart-2)" strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
              <Line dataKey="actual" name={t('health.actual')} stroke="var(--brand-primary)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-brand" />{t('health.actual')}</span>
          <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 border-t border-dashed border-chart-2" />{t('health.pred')}</span>
        </div>
      </Panel>

      <Panel title={t('health.runs')} subtitle="Holdout: 2025-07 → 2025-12">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('health.run')}</TableHead>
              <TableHead numeric>ROC-AUC</TableHead>
              <TableHead numeric>PR-AUC</TableHead>
              <TableHead numeric className="hidden sm:table-cell">Brier</TableHead>
              <TableHead numeric className="hidden sm:table-cell">Log loss</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data.runs.map((r, i) => (
              <TableRow key={r.name}>
                <TableCell className={i === 0 ? 'font-semibold text-primary' : ''}>{r.name}</TableCell>
                <TableCell numeric>{fmtNum(r.rocAuc, 4)}</TableCell>
                <TableCell numeric>{fmtNum(r.prAuc, 4)}</TableCell>
                <TableCell numeric className="hidden sm:table-cell">{fmtNum(r.brier, 4)}</TableCell>
                <TableCell numeric className="hidden sm:table-cell">{fmtNum(r.logLoss, 4)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}
