'use client';

import { CHART_THEME, formatTick } from '@/components/chart-utils';
import { Delta, Failed, Hero, Loading, Page, Panel, Segmented, Select, dayNames, deptColor, deptOptions, money, monthNames, num, occColor, pct, regionOptions, shortDate, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { useUrlParam } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { Fragment } from 'react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Data = {
  monthly: { yr: number; mon: number; admissions: number; occupancy: number }[];
  depts: { dept: string; line: string; admissions: number; revenue: number; margin: number; occupancy: number; growth: number | null }[];
  flu: { wk: string; flu: number; respiratory: number; other: number }[];
  edHeat: { dow: number; hr: number; arrivals: number; wait: number }[];
  campaigns: { dept: string; in_campaign: number; baseline: number }[];
  hospitals: { id: number; city: string; tier: string; admissions: number; revenue: number; occupancy: number; ed_wait: number | null; growth: number | null }[];
};

const TT = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 };
const YEAR_COLORS = ['var(--muted-foreground)', 'var(--chart-2)', 'var(--chart-1)'];

export function PatientFlow() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [dept, setDept] = useUrlParam('dept', 'ALL');
  const [days, setDays] = useUrlParam('days', '90');
  const { data, error, isPending } = useApi<Data>(`/api/analytics?region=${encodeURIComponent(region)}&dept=${encodeURIComponent(dept)}&days=${days}`);

  const years = [...new Set((data?.monthly ?? []).map((m) => m.yr))].sort();
  const yoy = monthNames().map((name, i) => {
    const row: Record<string, string | number | null> = { name };
    years.forEach((y) => { row[String(y)] = data?.monthly.find((m) => m.yr === y && m.mon === i + 1)?.admissions ?? null; });
    return row;
  });
  const heatMax = Math.max(...(data?.edHeat ?? []).map((x) => x.arrivals), 1);
  const lift = (data?.campaigns ?? []).map((c) => ({ dept: t(c.dept), lift: c.baseline ? c.in_campaign / c.baseline - 1 : 0 }));
  const deptMax = Math.max(...(data?.depts ?? []).map((d) => d.revenue), 1);

  return (
    <Page>
      <Hero
        eyebrow={t('Patient Flow · admissions, seasonality, emergency demand')}
        title={t('How is demand moving across the network?')}
        lede={t('Two years of daily activity by hospital and department, governed in Snowflake — compare years, see the flu season arrive and find the emergency peaks.')}
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
            <Select label={t('Department')} value={dept} onChange={setDept} options={deptOptions()} />
            <Segmented label={t('Period')} value={days} onChange={setDays} options={[{ value: '30', label: t('30d') }, { value: '90', label: t('90d') }, { value: '365', label: t('1y') }]} />
          </>
        }
      />
      {error && <Failed error={error} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('Admissions by month · year over year')} subtitle={dept === 'ALL' ? t('All departments') : t(dept)} delay={40}>
          {data ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={yoy} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="name" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                  <YAxis tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                  <Tooltip contentStyle={TT} formatter={(v) => num(Number(v))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {years.map((y, i) => <Line key={y} dataKey={String(y)} stroke={YEAR_COLORS[i + 3 - years.length] ?? 'var(--chart-1)'} strokeWidth={i === years.length - 1 ? 2.5 : 1.5} dot={false} connectNulls />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={288} />}
        </Panel>

        <Panel title={t('Flu season vs respiratory demand')} subtitle={t('Weekly avg daily admissions · flu-sensitive departments (Pulmonology, Pediatrics, Geriatrics) vs all others')} delay={80}>
          {data ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.flu} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="wk" tick={CHART_THEME.tick} tickFormatter={shortDate} minTickGap={50} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="l" tick={CHART_THEME.tick} tickFormatter={formatTick} axisLine={false} tickLine={false} width={44} />
                  <YAxis yAxisId="f" hide domain={[0, 1.4]} />
                  <Tooltip contentStyle={TT} labelFormatter={(l) => shortDate(String(l))}
                    formatter={(v, n) => [n === 'flu' ? Number(v).toFixed(2) : num(Number(v), 1), n === 'flu' ? t('Flu index') : n === 'respiratory' ? t('Flu-sensitive departments') : t('Other departments')]} />
                  <Area yAxisId="f" dataKey="flu" fill="var(--chart-2)" fillOpacity={0.15} stroke="var(--chart-2)" strokeOpacity={0.4} />
                  <Line yAxisId="l" dataKey="respiratory" stroke="var(--risk)" strokeWidth={2} dot={false} />
                  <Line yAxisId="l" dataKey="other" stroke="var(--chart-1)" strokeWidth={1.5} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={288} />}
        </Panel>
      </div>

      <Panel title={t('Departments')} subtitle={t('Last {d} days · revenue, admissions, margin, occupancy and growth vs prior period — click to filter', { d: days })} delay={120}>
        {data ? (
          <ul className="space-y-1.5">
            {data.depts.map((x) => (
              <li key={x.dept}>
                <button onClick={() => setDept(dept === x.dept ? 'ALL' : x.dept)}
                  className={cn('grid w-full grid-cols-[10rem_1fr_5rem_5rem_4rem_4rem_4rem] items-center gap-3 rounded-md px-1.5 py-1 text-left text-sm hover:bg-secondary/60', dept === x.dept && 'bg-primary/10 ring-1 ring-primary/40')}>
                  <span className="flex min-w-0 items-center gap-2 truncate"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: deptColor(x.dept) }} />{t(x.dept)}</span>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${(100 * x.revenue) / deptMax}%`, background: deptColor(x.dept) }} /></div>
                  <span className="text-right font-semibold tabular">{money(x.revenue)}</span>
                  <span className="text-right text-xs tabular text-muted-foreground">{num(x.admissions)}</span>
                  <span className="text-right text-xs tabular text-muted-foreground">{pct(x.margin, 0)}</span>
                  <span className="text-right text-xs font-semibold tabular" style={{ color: occColor(x.occupancy) }}>{pct(x.occupancy, 0)}</span>
                  <span className="text-right"><Delta value={x.growth} /></span>
                </button>
              </li>
            ))}
          </ul>
        ) : <Loading h={300} />}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={t('Emergency arrivals by weekday and hour')} subtitle={t('Average ED arrivals per hour · last {d} days · darker = busier', { d: days })} delay={160}>
          {data ? (
            <div className="overflow-x-auto">
              <div className="grid min-w-[640px] grid-cols-[2.5rem_repeat(24,1fr)] gap-[3px] text-[10px]">
                <span />
                {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center text-muted-foreground">{h % 3 === 0 ? h : ''}</span>)}
                {dayNames().map((dn, di) => (
                  <Fragment key={dn}>
                    <span className="self-center text-muted-foreground">{dn}</span>
                    {Array.from({ length: 24 }, (_, h) => {
                      const c = data.edHeat.find((x) => x.dow === di + 1 && x.hr === h);
                      const v = (c?.arrivals ?? 0) / heatMax;
                      return <span key={`${di}-${h}`} title={`${dn} ${h}:00 · ${num(c?.arrivals, 1)} ${t('arrivals')} · ${Math.round(c?.wait ?? 0)} ${t('min')}`} className="h-6 rounded-[3px]" style={{ background: `color-mix(in oklab, var(--risk) ${Math.round(10 + 85 * v)}%, transparent)` }} />;
                    })}
                  </Fragment>
                ))}
              </div>
            </div>
          ) : <Loading h={220} />}
        </Panel>
        <Panel title={t('Campaign lift')} subtitle={t('Weekday admissions during elective / screening campaigns vs baseline, last 12 months')} delay={200}>
          {data ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lift} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                  <XAxis type="number" tick={CHART_THEME.tick} tickFormatter={(v) => pct(v, 0)} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="dept" tick={CHART_THEME.tick} width={110} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={TT} formatter={(v) => [pct(Number(v), 1, true), t('Lift')]} />
                  <Bar dataKey="lift" fill="var(--signal)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Loading h={220} />}
        </Panel>
      </div>

      <Panel title={t('Hospital leaderboard')} subtitle={t('Last {d} days · click a hospital to open its digital twin', { d: days })} delay={240}>
        {data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr><th className="py-2">{t('Hospital')}</th><th>{t('Tier')}</th><th className="text-right">{t('Admissions')}</th><th className="text-right">{t('Revenue')}</th><th className="text-right">{t('Occupancy')}</th><th className="text-right">{t('Avg ED wait')}</th><th className="text-right">{t('Growth')}</th></tr>
              </thead>
              <tbody>
                {data.hospitals.map((h) => (
                  <tr key={h.id} className="border-t border-border/60">
                    <td className="py-2 font-medium"><Link href={`/twin?hospital=${h.id}`} className="hover:text-primary hover:underline">Snow Health {h.city}</Link></td>
                    <td className="text-muted-foreground">{t(h.tier)}</td>
                    <td className="text-right tabular">{num(h.admissions)}</td>
                    <td className="text-right tabular">{money(h.revenue)}</td>
                    <td className="text-right font-semibold tabular" style={{ color: occColor(h.occupancy) }}>{pct(h.occupancy)}</td>
                    <td className="text-right tabular">{h.ed_wait != null ? `${Math.round(h.ed_wait)} ${t('min')}` : '—'}</td>
                    <td className="text-right"><Delta value={h.growth} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Loading h={240} />}
      </Panel>
      {isPending && <p className="text-xs text-muted-foreground">{t('Loading…')}</p>}
    </Page>
  );
}
