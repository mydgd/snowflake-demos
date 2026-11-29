'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, Select, categoryOptions, dayNames, monthNames, money, num, pct, regionOptions, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useUrlParam } from '@/lib/use-url-state';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Perf = {
  kpi: { rev: number; fees: number; nii: number; accts: number; txns: number; volume: number; campaign_share: number };
  monthly: { yr: number; mon: number; rev: number }[];
  cats: { category: string; rev: number; accts: number; fees: number; nii: number }[];
  topProducts: { product_code: string; product_name: string; category: string; target_segment: string; rev: number; accts: number; txns: number }[];
  campaign: { category: string; lift: number; avg_uplift: number }[];
  branches: { branch_id: number; branch_name: string; city: string; region: string; branch_format: string; rev: number; accts: number; txns: number }[];
  heat: { dow: number; hr: number; visitors: number; wait: number }[];
  rate: { m: string; policy_rate: number; loans: number; deposits: number }[];
};

const YEAR_COLORS = ['var(--chart-axis)', 'var(--chart-2)', 'var(--chart-1)'];

function Heatstrip({ heat }: { heat: Perf['heat'] }) {
  const max = Math.max(...heat.map((h) => h.visitors), 1);
  const DOW = dayNames().slice(0, 6);
  const hours = Array.from(new Set(heat.map((h) => h.hr))).sort((a, b) => a - b);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-[11px]" aria-label="Average branch visitors by weekday and hour">
        <thead>
          <tr>
            <th />
            {hours.map((h) => (
              <th key={h} className="font-normal text-muted-foreground">{String(h).padStart(2, '0')}:00</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DOW.map((d, i) => (
            <tr key={d}>
              <th className="pr-1 text-left font-normal text-muted-foreground">{d}</th>
              {hours.map((h) => {
                const c = heat.find((x) => x.dow === i + 1 && x.hr === h);
                const k = c ? c.visitors / max : 0;
                return (
                  <td
                    key={h}
                    title={c ? t('{d} {h}:00 — {v} visitors/branch, {w} min avg wait', { d, h, v: num(c.visitors), w: num(c.wait, 1) }) : ''}
                    className="h-7 min-w-6 rounded"
                    style={{ background: c ? `color-mix(in oklab, var(--chart-1) ${Math.round(k * 100)}%, var(--secondary))` : 'transparent' }}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PerformanceView() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [category, setCategory] = useUrlParam('category', 'ALL');
  const [days, setDays] = useUrlParam('days', '90');
  const { data, error, isPending, isFetching } = useApi<Perf>(`/api/performance?region=${encodeURIComponent(region)}&category=${encodeURIComponent(category)}&days=${days}`);

  const years = Array.from(new Set((data?.monthly ?? []).map((m) => m.yr))).sort();
  const yoy = monthNames().map((m, i) => {
    const row: Record<string, string | number> = { m };
    years.forEach((y) => {
      const v = data?.monthly.find((x) => x.yr === y && x.mon === i + 1);
      if (v) row[String(y)] = v.rev;
    });
    return row;
  });
  const topCat = data?.cats[0];
  const totalCat = data?.cats.reduce((s, c) => s + Math.max(0, c.rev), 0) || 1;
  const lead = data?.campaign[0];
  const maxRev = Math.max(...(data?.cats ?? []).map((c) => Math.abs(c.rev)), 1);

  return (
    <Page>
      <Hero
        eyebrow={t('Branch & product performance')}
        title={data && topCat ? t('{rev} revenue in {days} days — {cat} drives {share}', { rev: money(data.kpi.rev), days, cat: t(topCat.category), share: pct(topCat.rev / totalCat, 0) }) : t('Branch & product performance')}
        lede={lead ? t('Campaigns lift {cat} transactions by {lift} on average — the strongest response in the portfolio.', { cat: t(lead.category), lift: pct(lead.lift, 0) }) : undefined}
        actions={
          <>
            <Select label={t('Region')} value={region} onChange={setRegion} options={regionOptions()} />
            <Select label={t('Category')} value={category} onChange={setCategory} options={categoryOptions()} />
            <Segmented label={t('Period')} value={days} onChange={setDays} options={[{ value: '30', label: t('30d') }, { value: '90', label: t('90d') }, { value: '365', label: t('1y') }]} />
          </>
        }
      />

      {error ? (
        <Failed error={error} />
      ) : (
        <div className={isFetching ? 'opacity-80 transition-opacity' : 'transition-opacity'}>
          <section className="rise grid gap-6 rounded-xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5">
            {isPending || !data ? (
              <div className="col-span-full"><Loading h={60} /></div>
            ) : (
              <>
                <Kpi label={t('Total revenue')} value={money(data.kpi.rev)} hint={t('last {days} days', { days })} />
                <Kpi label={t('Fee income')} value={money(data.kpi.fees)} hint={t('{p} of revenue', { p: pct(data.kpi.fees / data.kpi.rev, 0) })} />
                <Kpi label={t('Net interest income')} value={money(data.kpi.nii)} hint={t('after deposit interest')} />
                <Kpi label={t('New accounts')} value={num(data.kpi.accts)} hint={t('{p} during campaigns', { p: pct(data.kpi.campaign_share, 0) })} />
                <Kpi label={t('Transaction volume')} value={money(data.kpi.volume)} hint={t('{n} transactions', { n: num(data.kpi.txns) })} />
              </>
            )}
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
            <Panel title={t('Monthly revenue, year over year')} subtitle={t('Complete months only · fees + net interest income')} delay={60}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={yoy} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="m" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={(v) => `₺${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={56} />
                      <Tooltip content={<ChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      {years.map((y, i) => (
                        <Line key={y} dataKey={String(y)} name={String(y)} stroke={YEAR_COLORS[(i + 3 - years.length) % 3]} strokeWidth={i === years.length - 1 ? 3 : 1.75} dot={false} connectNulls />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title={t('Product mix')} subtitle={t('Bar = revenue · number = new accounts · click to filter')} delay={100}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <ul className="space-y-3">
                  {data.cats.map((c, i) => (
                    <li key={c.category}>
                      <button
                        className="group block w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => setCategory(category === c.category ? 'ALL' : c.category)}
                        title={t('Filter to this category')}
                      >
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="font-medium group-hover:text-primary">{t(c.category)}</span>
                          <span className="tabular text-muted-foreground">
                            {money(c.rev)} · <span className="font-semibold text-foreground">{num(c.accts)}</span>
                          </span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-secondary">
                          <div className="h-2 rounded-full" style={{ width: `${(Math.abs(c.rev) / maxRev) * 100}%`, background: c.rev < 0 ? 'var(--chart-3)' : i === 0 ? 'var(--chart-1)' : 'var(--chart-2)', opacity: 1 - i * 0.06 }} />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Panel title={t('Policy rate vs originations')} subtitle={t('Monthly new loans + mortgages and time deposits against the central bank rate')} delay={140}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.rate} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="m" tickFormatter={(d) => { const [y, mo] = String(d).split('-'); return `${monthNames()[Number(mo) - 1]} ${y.slice(2)}`; }} tick={CHART_THEME.tick} axisLine={false} tickLine={false} minTickGap={30} />
                      <YAxis yAxisId="l" tickFormatter={formatTick} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={44} />
                      <YAxis yAxisId="r" orientation="right" tickFormatter={(v) => `${v}%`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={36} domain={[25, 55]} />
                      <Tooltip content={<ChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line yAxisId="l" dataKey="loans" name={t('Loan + mortgage originations')} stroke="var(--chart-1)" strokeWidth={2.5} dot={false} />
                      <Line yAxisId="l" dataKey="deposits" name={t('Time deposit openings')} stroke="var(--chart-2)" strokeWidth={2} dot={false} />
                      <Line yAxisId="r" type="stepAfter" dataKey="policy_rate" name={t('Policy rate %')} stroke="var(--chart-3)" strokeDasharray="4 3" dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('Campaign lift by category')} subtitle={t('Avg transactions/day during campaigns vs regular non-holiday days, last 12 months')} delay={180}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.campaign.map((p) => ({ ...p, category: t(p.category) }))} layout="vertical" margin={{ left: 8, right: 24 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                      <XAxis type="number" tickFormatter={(v) => pct(v, 0)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="category" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={110} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="lift" name={t('Transaction lift')} radius={[0, 6, 6, 0]}>
                        {data.campaign.map((p, i) => (
                          <Cell key={p.category} fill={i < 2 ? 'var(--chart-1)' : 'var(--chart-2)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
            <Panel title={t('When customers visit branches')} subtitle={t('Avg visitors per branch by weekday × hour · {r}', { r: region === 'ALL' ? t('all regions') : t(region) })} delay={200}>
              {isPending || !data ? <Loading /> : <Heatstrip heat={data.heat} />}
            </Panel>
            <Panel title={t('Top 10 products')} subtitle={t('by revenue · last {days} days', { days })} bodyClassName="p-0 pt-3" delay={220}>
              {isPending || !data ? (
                <div className="p-5"><Loading /></div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Product')}</TableHead>
                      <TableHead>{t('Segment')}</TableHead>
                      <TableHead numeric>{t('New accounts')}</TableHead>
                      <TableHead numeric>{t('Revenue')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.topProducts.map((s) => (
                      <TableRow key={s.product_code}>
                        <TableCell className="max-w-56">
                          <span className="block truncate font-medium">{s.product_name}</span>
                          <span className="text-xs text-muted-foreground">{s.product_code} · {t(s.category)}</span>
                        </TableCell>
                        <TableCell>{t(s.target_segment)}</TableCell>
                        <TableCell numeric>{num(s.accts)}</TableCell>
                        <TableCell numeric>{money(s.rev)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
          </div>

          <div className="mt-6">
            <Panel title={t('Branch leaderboard')} subtitle={t('Revenue · new accounts · click a branch to open its twin')} bodyClassName="p-0 pt-3" delay={240}>
              {isPending || !data ? (
                <div className="p-5"><Loading /></div>
              ) : (
                <div className="grid sm:grid-cols-2">
                  {[data.branches.slice(0, 8), data.branches.slice(8)].map((half, h) => (
                    <Table key={h}>
                      <TableBody>
                        {half.map((s, i) => (
                          <TableRow key={s.branch_id}>
                            <TableCell className="w-8 text-muted-foreground tabular">{h * 8 + i + 1}</TableCell>
                            <TableCell>
                              <Link href={`/twin?branch=${s.branch_id}`} className="font-medium hover:text-primary">{s.branch_name.replace('Snow Bank ', '')}</Link>
                              <span className="ml-2 text-xs text-muted-foreground">{t(s.branch_format)} · {t(s.region)}</span>
                            </TableCell>
                            <TableCell numeric className="text-muted-foreground">{num(s.accts)}</TableCell>
                            <TableCell numeric>{money(s.rev)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ))}
                </div>
              )}
            </Panel>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">{t('Source: DEMO.BANKING.V_BANKING_ENRICHED and BRANCH_FOOTFALL, through the last complete day.')}</p>
        </div>
      )}
    </Page>
  );
}
