'use client';

import { CHART_THEME, ChartTooltip, formatTick } from '@/components/chart-utils';
import { Failed, Hero, Kpi, Loading, Page, Panel, Segmented, Select, categoryOptions, dayNames, monthNames, money, num, pct, regionOptions, useApi } from '@/components/kit';
import { tr as t } from '@/lib/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useUrlParam } from '@/lib/use-url-state';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Sales = {
  kpi: { rev: number; gm: number; units: number; asp: number; promo_share: number };
  monthly: { yr: number; mon: number; rev: number }[];
  cats: { category: string; rev: number; gm: number; gm_pct: number }[];
  topSkus: { sku: string; product_name: string; category: string; brand: string; rev: number; units: number; gm_pct: number }[];
  promo: { category: string; lift: number; avg_discount: number }[];
  stores: { store_name: string; city: string; region: string; store_format: string; rev: number; gm_pct: number; units: number }[];
  heat: { dow: number; hr: number; visitors: number; conv: number }[];
  brands: { brand: string; rev: number }[];
};

const YEAR_COLORS = ['var(--chart-axis)', 'var(--chart-2)', 'var(--chart-1)'];

function Heatstrip({ heat }: { heat: Sales['heat'] }) {
  const max = Math.max(...heat.map((h) => h.visitors), 1);
  const DOW = dayNames();
  const hours = Array.from(new Set(heat.map((h) => h.hr))).sort((a, b) => a - b);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-[11px]" aria-label="Average visitors by weekday and hour">
        <thead>
          <tr>
            <th />
            {hours.map((h) => (
              <th key={h} className="font-normal text-muted-foreground">{h % 12 || 12}{h < 12 ? 'a' : 'p'}</th>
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
                    title={c ? t('{d} {h}:00 — {v} visitors/store, {c} conversion', { d, h, v: num(c.visitors), c: pct(c.conv) }) : ''}
                    className="h-7 min-w-6 rounded"
                    style={{ background: `color-mix(in oklab, var(--chart-2) ${Math.round(k * 100)}%, var(--secondary))` }}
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

export function SalesView() {
  const [region, setRegion] = useUrlParam('region', 'ALL');
  const [category, setCategory] = useUrlParam('category', 'ALL');
  const [days, setDays] = useUrlParam('days', '90');
  const { data, error, isPending, isFetching } = useApi<Sales>(`/api/sales?region=${encodeURIComponent(region)}&category=${encodeURIComponent(category)}&days=${days}`);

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
  const totalCat = data?.cats.reduce((s, c) => s + c.rev, 0) ?? 1;
  const lead = data?.promo[0];

  return (
    <Page>
      <Hero
        eyebrow={t('Sales performance')}
        title={
          data && topCat ? (
            t('{rev} in {days} days — {cat} drives {share}', { rev: money(data.kpi.rev), days, cat: t(topCat.category), share: pct(topCat.rev / totalCat, 0) })
          ) : (
            t('Sales performance')
          )
        }
        lede={lead ? t('Promotions lift {cat} unit sales by {lift} on average — the strongest response in the portfolio.', { cat: t(lead.category), lift: pct(lead.lift, 0) }) : undefined}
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
                <Kpi label={t('Net revenue')} value={money(data.kpi.rev)} hint={t('last {days} days', { days })} />
                <Kpi label={t('Gross margin')} value={pct(data.kpi.gm / data.kpi.rev)} hint={money(data.kpi.gm)} />
                <Kpi label={t('Units')} value={num(data.kpi.units)} />
                <Kpi label={t('Avg selling price')} value={money(data.kpi.asp)} />
                <Kpi label={t('Revenue on promotion')} value={pct(data.kpi.promo_share)} hint={t('share of net revenue')} />
              </>
            )}
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
            <Panel title={t('Monthly revenue, year over year')} subtitle={t('Complete months only · the Nov–Dec holiday spike is the story')} delay={60}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={yoy} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                      <XAxis dataKey="m" tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={(v) => `$${formatTick(v)}`} tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={56} />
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

            <Panel title={t('Category mix & margin')} subtitle={t('Bar = share of revenue · number = gross margin %')} delay={100}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <ul className="space-y-3">
                  {data.cats.map((c, i) => (
                    <li key={c.category}>
                      <button
                        className="group block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                        onClick={() => setCategory(category === c.category ? 'ALL' : c.category)}
                        title={t('Filter to this category')}
                      >
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="font-medium group-hover:text-primary">{t(c.category)}</span>
                          <span className="tabular text-muted-foreground">
                            {money(c.rev)} · <span className="font-semibold text-foreground">{pct(c.gm_pct, 0)}</span>
                          </span>
                        </div>
                        <div className="mt-1 h-2 rounded-full bg-secondary">
                          <div className="h-2 rounded-full" style={{ width: `${(c.rev / data.cats[0].rev) * 100}%`, background: i === 0 ? 'var(--chart-1)' : 'var(--chart-2)', opacity: 1 - i * 0.07 }} />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Panel title={t('Promotion lift by category')} subtitle={t('Avg units/day on promo vs regular non-holiday days, last 12 months')} delay={140}>
              {isPending || !data ? (
                <Loading />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.promo.map((p) => ({ ...p, category: t(p.category) }))} layout="vertical" margin={{ left: 8, right: 24 }}>
                      <CartesianGrid stroke={CHART_THEME.grid} horizontal={false} />
                      <XAxis type="number" tickFormatter={(v) => pct(v, 0)} tick={CHART_THEME.tick} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="category" tick={CHART_THEME.tick} axisLine={false} tickLine={false} width={120} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="lift" name={t('Unit lift')} radius={[0, 6, 6, 0]}>
                        {data.promo.map((p, i) => (
                          <Cell key={p.category} fill={i < 2 ? 'var(--chart-1)' : 'var(--chart-2)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title={t('When shoppers come in')} subtitle={t('Avg visitors per store by weekday × hour · {r}', { r: region === 'ALL' ? t('all regions') : t(region) })} delay={180}>
              {isPending || !data ? <Loading /> : <Heatstrip heat={data.heat} />}
            </Panel>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
            <Panel title={t('Top 10 SKUs')} subtitle={t('by net revenue · last {days} days', { days })} bodyClassName="p-0 pt-3" delay={200}>
              {isPending || !data ? (
                <div className="p-5"><Loading /></div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Product')}</TableHead>
                      <TableHead>{t('Category')}</TableHead>
                      <TableHead numeric>{t('Units')}</TableHead>
                      <TableHead numeric>{t('Revenue')}</TableHead>
                      <TableHead numeric>{t('Margin')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.topSkus.map((s) => (
                      <TableRow key={s.sku}>
                        <TableCell className="max-w-56">
                          <span className="block truncate font-medium">{s.product_name}</span>
                          <span className="text-xs text-muted-foreground">{s.sku}</span>
                        </TableCell>
                        <TableCell>{t(s.category)}</TableCell>
                        <TableCell numeric>{num(s.units)}</TableCell>
                        <TableCell numeric>{money(s.rev)}</TableCell>
                        <TableCell numeric>{pct(s.gm_pct, 0)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
            <Panel title={t('Store leaderboard')} subtitle={t('Net revenue · format')} bodyClassName="p-0 pt-3" delay={240}>
              {isPending || !data ? (
                <div className="p-5"><Loading /></div>
              ) : (
                <div className="max-h-[440px] overflow-y-auto">
                  <Table>
                    <TableBody>
                      {data.stores.map((s, i) => (
                        <TableRow key={s.store_name}>
                          <TableCell className="w-8 text-muted-foreground tabular">{i + 1}</TableCell>
                          <TableCell>
                            <span className="font-medium">{s.city}</span>
                            <span className="ml-2 text-xs text-muted-foreground">{t(s.store_format)} · {t(s.region)}</span>
                          </TableCell>
                          <TableCell numeric>{money(s.rev)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}
    </Page>
  );
}
