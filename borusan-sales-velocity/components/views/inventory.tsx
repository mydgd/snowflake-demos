'use client';

import { ChipGroup, Panel } from '@/components/kit';
import { useT } from '@/components/lang-provider';
import type { MsgKey } from '@/lib/i18n';
import { Empty, ErrorState, getJson, Loading } from '@/components/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { scoreListing } from '@/components/views/scorer';
import { VehicleDrawer } from '@/components/vehicle-drawer';
import { AS_OF } from '@/lib/constants';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Info, SlidersHorizontal } from 'lucide-react';
import { RangeSlider } from '@/components/range-slider';
import { MultiSelect } from '@/components/multi-select';
import { useCallback, useMemo, useState, type ReactNode } from 'react';

type Range = [number, number];
type RangeKey = 'days' | 'overdue' | 'price' | 'ratio' | 'year' | 'km';
type Facets = { brands: string[]; cities: string[]; fuels: string[]; total: number } & Record<RangeKey, Range>;
type Status = '' | 'OVERDUE' | 'AT_RISK' | 'ON_TRACK';   // '' = all active listings
type Filters = { status: Status; city: string; fuel: string; ranges: Partial<Record<RangeKey, Range>> };
const NO_FILTERS: Filters = { status: '', city: '', fuel: '', ranges: {} };
const RANGE_PARAM: Record<RangeKey, string> = { days: 'days', overdue: 'overdue', price: 'price', ratio: 'ratio', year: 'year', km: 'km' };

type SortKey = 'VEHICLE' | 'CITY' | 'DAYS' | 'OVERDUE' | 'PRICE' | 'RATIO' | 'SUGGESTED';
type SortState = { key: SortKey; dir: 'ASC' | 'DESC' } | null;   // null = risk ranking
const SORT_LABEL: Record<SortKey, MsgKey> = {
  VEHICLE: 'inv.vehicle', CITY: 'inv.city', DAYS: 'inv.daysListed', OVERDUE: 'inv.overdue', PRICE: 'inv.price', RATIO: 'inv.ratio', SUGGESTED: 'inv.suggested',
};

/** Click: sort by this column (text A→Z, numbers high→low first); again: reverse; third time: back to risk ranking. */
function nextSort(cur: SortState, key: SortKey): SortState {
  const first = key === 'VEHICLE' || key === 'CITY' ? 'ASC' : 'DESC';
  if (!cur || cur.key !== key) return { key, dir: first };
  if (cur.dir === first) return { key, dir: first === 'ASC' ? 'DESC' : 'ASC' };
  return null;
}

/** Sortable column header: the label sorts, the info icon explains the column. */
function SortHead({ k, label, tip, sort, onSort, numeric, className, align }: {
  k: SortKey; label: string; tip: string; sort: SortState; onSort: (k: SortKey) => void;
  numeric?: boolean; className?: string; align?: 'left' | 'right';
}) {
  const active = sort?.key === k;
  const Icon = !active ? ArrowUpDown : sort.dir === 'ASC' ? ArrowUp : ArrowDown;
  return (
    <TableHead numeric={numeric} className={className}
      aria-sort={active ? (sort.dir === 'ASC' ? 'ascending' : 'descending') : 'none'}>
      <span className={`inline-flex items-center gap-1 ${numeric ? 'flex-row-reverse' : ''}`}>
        <button type="button" onClick={() => onSort(k)}
          className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${active ? 'text-primary' : ''}`}>
          {label}
          <Icon className={`h-3 w-3 ${active ? '' : 'opacity-40'}`} aria-hidden />
        </button>
        <HeadTip label="" tip={tip} align={align} />
      </span>
    </TableHead>
  );
}

/** Same rule as the ON_TRACK status filter: not yet past the expected days to sale. */
const onTrack = (it: { daysListed: number; expectedDays: number }) => it.daysListed <= it.expectedDays;
const overdueColor = (x: number) => (x < 1 ? 'var(--risk-dusuk)' : x >= 3 ? 'var(--risk-kritik)' : 'var(--risk-yuksek)');
const fmtShortTry = (x: number) => (x >= 1e6 ? `₺${(x / 1e6).toFixed(x >= 1e7 ? 0 : 1)}M` : `₺${Math.round(x / 1000)}k`);

/** First / previous / page x of y / next / last. */
function Pager({ page, pages, busy, onPage }: { page: number; pages: number; busy: boolean; onPage: (p: number) => void }) {
  const { t, fmtNum } = useT();
  const btn = 'inline-flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 disabled:hover:text-muted-foreground';
  return (
    <nav aria-label={t('inv.pager')} className="mt-4 flex flex-wrap items-center justify-end gap-2 text-xs">
      <button type="button" className={btn} disabled={busy || page <= 1} onClick={() => onPage(1)} aria-label={t('inv.firstPage')}><ChevronsLeft className="h-4 w-4" /></button>
      <button type="button" className={`${btn} w-auto gap-1 px-3`} disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className="h-4 w-4" />{t('inv.prevPage')}
      </button>
      <span className="px-2 tabular-nums" aria-live="polite">{t('inv.pageOf', { page: fmtNum(page), pages: fmtNum(pages) })}</span>
      <button type="button" className={`${btn} w-auto gap-1 border-primary/40 bg-primary/10 px-3 font-semibold text-primary hover:bg-primary/20 hover:text-primary`} disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>
        {t('inv.nextPage')}<ChevronRight className="h-4 w-4" />
      </button>
      <button type="button" className={btn} disabled={busy || page >= pages} onClick={() => onPage(pages)} aria-label={t('inv.lastPage')}><ChevronsRight className="h-4 w-4" /></button>
    </nav>
  );
}

/** Column header with a hover / keyboard-focus explanation. */
function HeadTip({ label, tip, align = 'left' }: { label: ReactNode; tip: string; align?: 'left' | 'right' }) {
  return (
    <span className="group relative inline-flex cursor-help items-center gap-1 outline-none" tabIndex={0} aria-label={label ? `${label}: ${tip}` : tip}>
      {label}
      <Info className="h-3 w-3 opacity-50 group-hover:opacity-100 group-focus:opacity-100" aria-hidden />
      <span role="tooltip"
        className={`pointer-events-none absolute top-full z-30 mt-2 w-64 whitespace-normal break-words rounded-xl border border-primary/30 px-3 py-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-foreground opacity-0 shadow-xl backdrop-blur transition-opacity group-hover:opacity-100 group-focus:opacity-100 ${align === 'right' ? 'right-0' : 'left-0'}`}
        style={{ background: 'color-mix(in oklab, var(--primary) 10%, var(--popover))' }}>
        {tip}
      </span>
    </span>
  );
}

type Item = {
  id: string; brand: string; model: string; fuel: string; year: number; city: string; km: number;
  daysListed: number; expectedDays: number; overdue: number; price: number; market: number; ratio: number;
  priceChanges: number; suggested: number; painted: number; lokal: number; degisen: number; damage: number;
};
type Sim = { state: 'loading' } | { state: 'done'; p7: number; days: number } | { state: 'error' };

export function InventoryView({ brand, setBrand, car, setCar }: {
  brand: string; setBrand: (b: string) => void; car: string; setCar: (id: string) => void;
}) {
  const { t, v, fmtTry, fmtPct, fmtNum, fmtDate } = useT();
  const [sort, setSort] = useState<SortState>(null);
  const onSort = (k: SortKey) => { setPage(1); setSort((s) => nextSort(s, k)); };
  const [filters, setFiltersRaw] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  // Any change to filters, sort or brand starts again from page 1.
  const setFilters: typeof setFiltersRaw = (v) => { setPage(1); setFiltersRaw(v); };
  const facets = useQuery({ queryKey: ['inventory-facets'], queryFn: () => getJson<Facets>('/api/inventory/facets'), staleTime: Infinity });
  // A handle left at the slider's end means "no bound", so outliers beyond the bounds still match.
  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (brand) p.set('brand', brand);
    if (sort) { p.set('sort', sort.key); p.set('dir', sort.dir); }
    p.set('status', filters.status || 'ALL');
    if (filters.city) p.set('city', filters.city);
    if (filters.fuel) p.set('fuel', filters.fuel);
    const f = facets.data;
    for (const [k, r] of Object.entries(filters.ranges) as [RangeKey, Range][]) {
      if (!f || !r) continue;
      if (r[0] > f[k][0]) p.set(`${RANGE_PARAM[k]}Min`, String(r[0]));
      if (r[1] < f[k][1]) p.set(`${RANGE_PARAM[k]}Max`, String(r[1]));
    }
    if (page > 1) p.set('page', String(page));
    return p.toString();
  }, [brand, sort, filters, facets.data, page]);
  const brandList = useMemo(() => (brand ? brand.split(',').filter(Boolean) : []), [brand]);
  const activeFilters = (brandList.length ? 1 : 0) + (filters.status ? 1 : 0) + (filters.city ? 1 : 0) + (filters.fuel ? 1 : 0) + Object.keys(filters.ranges).length;
  const setRange = (k: RangeKey, r: Range) => setFilters((f) => {
    const ranges = { ...f.ranges };
    if (facets.data && r[0] <= facets.data[k][0] && r[1] >= facets.data[k][1]) delete ranges[k];
    else ranges[k] = r;
    return { ...f, ranges };
  });
  const q = useQuery({
    queryKey: ['inventory', params],
    queryFn: () => getJson<{ total: number; page: number; pageSize: number; items: Item[] }>(`/api/inventory?${params}`),
    placeholderData: (prev) => prev,   // keep rows on screen while a new sort loads
    staleTime: 5 * 60_000,
  });
  const [sims, setSims] = useState<Record<string, Sim>>({});
  const close = useCallback(() => setCar(''), [setCar]);

  async function simulate(it: Item) {
    setSims((s) => ({ ...s, [it.id]: { state: 'loading' } }));
    try {
      const r = await scoreListing({
        brand: it.brand, model: it.model, fuel: it.fuel, year: it.year, km: it.km, price: it.suggested,
        painted: it.painted, lokal: it.lokal, degisen: it.degisen, damage: it.damage, city: it.city,
      });
      setSims((s) => ({ ...s, [it.id]: r.notFound ? { state: 'error' } : { state: 'done', p7: r.asking.p7, days: r.asking.days } }));
    } catch {
      setSims((s) => ({ ...s, [it.id]: { state: 'error' } }));
    }
  }

  return (
    <div className="space-y-6">
      <Panel
        title={t('inv.title')}
        subtitle={t('inv.sub', { date: fmtDate(AS_OF) })}
        action={null}
        bodyClassName="space-y-4 p-5"
      >
        <div className="flex flex-wrap items-center gap-3">
          <ChipGroup
            options={(['OVERDUE', 'AT_RISK', 'ON_TRACK'] as const).map((x) => ({ value: x, label: t(`inv.status.${x}` as MsgKey) }))}
            value={filters.status}
            onChange={(x) => setFilters((f) => ({ ...f, status: x }))}
            allLabel={t('inv.status.ALL')}
          />
          {activeFilters > 0 && (
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-primary bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              <SlidersHorizontal className="h-3.5 w-3.5" />{t('inv.filters')} · {activeFilters}
            </span>
          )}
          {activeFilters > 0 && (
            <button type="button" onClick={() => { setFilters(NO_FILTERS); setBrand(''); }} className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground">
              {t('inv.clearFilters')}
            </button>
          )}
        </div>
        {(
          <div className="grid gap-x-6 gap-y-4 rounded-2xl border border-border/70 bg-background/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {!facets.data ? (
              facets.error ? <ErrorState message={facets.error.message} onRetry={() => facets.refetch()} /> : <Loading />
            ) : (
              <>
                <MultiSelect label={t('scorer.brand')} options={facets.data.brands} value={brandList}
                  onChange={(b) => { setPage(1); setBrand(b.join(',')); }} allLabel={t('inv.all')} searchLabel={t('inv.searchBrand')}
                  clearLabel={t('inv.clearBrands')} selectedLabel={(n) => t('inv.nBrands', { n })} />
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium">{t('inv.city')}</span>
                  <select value={filters.city} onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs focus-visible:outline-2 focus-visible:outline-ring">
                    <option value="">{t('inv.allCities')}</option>
                    {facets.data.cities.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium">{t('scorer.fuel')}</span>
                  <select value={filters.fuel} onChange={(e) => setFilters((f) => ({ ...f, fuel: e.target.value }))}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs focus-visible:outline-2 focus-visible:outline-ring">
                    <option value="">{t('inv.allFuels')}</option>
                    {facets.data.fuels.map((x) => <option key={x} value={x}>{v(x)}</option>)}
                  </select>
                </label>
                <RangeSlider label={t('inv.daysListed')} min={facets.data.days[0]} max={facets.data.days[1]}
                  value={filters.ranges.days ?? facets.data.days} onCommit={(r) => setRange('days', r)} format={(x) => `${fmtNum(x)} ${t('common.days')}`} />
                <RangeSlider label={t('inv.overdue')} min={facets.data.overdue[0]} max={facets.data.overdue[1]} step={0.1}
                  value={filters.ranges.overdue ?? facets.data.overdue} onCommit={(r) => setRange('overdue', r)} format={(x) => `${fmtNum(x, 1)}×`} />
                <RangeSlider label={t('inv.price')} min={facets.data.price[0]} max={facets.data.price[1]} step={10_000} scale="log"
                  value={filters.ranges.price ?? facets.data.price} onCommit={(r) => setRange('price', r)} format={fmtShortTry} />
                <RangeSlider label={t('inv.ratio')} min={facets.data.ratio[0]} max={facets.data.ratio[1]} step={0.01}
                  value={filters.ranges.ratio ?? facets.data.ratio} onCommit={(r) => setRange('ratio', r)} format={(x) => fmtPct(x, 0)} />
                <RangeSlider label={t('scorer.year')} min={facets.data.year[0]} max={facets.data.year[1]}
                  value={filters.ranges.year ?? facets.data.year} onCommit={(r) => setRange('year', r)} format={(x) => String(x)} />
                <RangeSlider label={t('scorer.km')} min={facets.data.km[0]} max={facets.data.km[1]} step={5_000}
                  value={filters.ranges.km ?? facets.data.km} onCommit={(r) => setRange('km', r)} format={(x) => `${fmtNum(x / 1000)}k`} />
              </>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {q.data && <b className="font-semibold text-foreground">{t('inv.matches', { n: fmtNum(q.data.total) })}</b>}
            {q.data && q.data.total > 0 && <> · {t('inv.showingRange', { from: fmtNum((q.data.page - 1) * q.data.pageSize + 1), to: fmtNum((q.data.page - 1) * q.data.pageSize + q.data.items.length) })}</>}
            {' · '}{t('inv.rowHint')}
          </span>
          <span className="inline-flex items-center gap-2">
            {t('inv.sortedBy')}: <b className="font-semibold text-foreground">{sort ? `${t(SORT_LABEL[sort.key])} ${sort.dir === 'ASC' ? '↑' : '↓'}` : t('inv.sortRisk')}</b>
            {sort && <button type="button" onClick={() => { setPage(1); setSort(null); }} className="rounded-full border border-border px-2 py-0.5 hover:text-foreground">{t('inv.sortReset')}</button>}
            {q.isFetching && !q.isPending && <span aria-live="polite">{t('common.loading')}</span>}
          </span>
        </div>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <Empty />
      ) : (
        <div>
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead k="VEHICLE" label={t('inv.vehicle')} tip={t('inv.tip.vehicle')} sort={sort} onSort={onSort} />
                <SortHead k="CITY" className="hidden md:table-cell" label={t('inv.city')} tip={t('inv.tip.city')} sort={sort} onSort={onSort} />
                <SortHead k="DAYS" numeric label={t('inv.daysListed')} tip={t('inv.tip.daysListed')} sort={sort} onSort={onSort} />
                <SortHead k="OVERDUE" numeric className="hidden sm:table-cell" label={t('inv.overdue')} tip={t('inv.tip.overdue')} sort={sort} onSort={onSort} />
                <SortHead k="PRICE" numeric align="right" label={t('inv.price')} tip={t('inv.tip.price')} sort={sort} onSort={onSort} />
                <SortHead k="RATIO" numeric align="right" className="hidden lg:table-cell" label={t('inv.ratio')} tip={t('inv.tip.ratio')} sort={sort} onSort={onSort} />
                <SortHead k="SUGGESTED" numeric align="right" label={t('inv.suggested')} tip={t('inv.tip.suggested')} sort={sort} onSort={onSort} />
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.items.map((it) => {
                const sim = sims[it.id];
                return (
                  <TableRow key={it.id} tabIndex={0} aria-selected={car === it.id}
                    onClick={() => setCar(it.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setCar(it.id);
                      }
                    }}
                    className={`cursor-pointer focus-visible:outline-2 focus-visible:outline-ring ${car === it.id ? 'bg-primary/10' : ''}`}>
                    <TableCell className="max-w-56">
                      <div className="truncate font-medium">{it.year} {it.brand} {it.model}</div>
                      <div className="truncate text-xs text-muted-foreground">{v(it.fuel)} · {fmtNum(it.km)} km · {it.id}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{it.city}</TableCell>
                    <TableCell numeric>
                      {fmtNum(it.daysListed)}
                      <span className="block text-xs text-muted-foreground">{t('inv.expected')} {fmtNum(it.expectedDays, 1)}</span>
                    </TableCell>
                    <TableCell numeric className="hidden sm:table-cell">
                      {onTrack(it) ? (
                        <span className="inline-flex min-w-10 justify-center rounded-full px-2.5 py-0.5 text-xs font-semibold" title={t('inv.onTrack')} aria-label={t('inv.onTrack')}
                          style={{ color: 'var(--risk-dusuk)', background: 'color-mix(in oklab, var(--risk-dusuk) 16%, transparent)' }}>–</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color: overdueColor(it.overdue), background: `color-mix(in oklab, ${overdueColor(it.overdue)} 16%, transparent)` }}>
                          {fmtNum(it.overdue, 1)}×
                        </span>
                      )}
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap">{fmtTry(it.price)}</TableCell>
                    <TableCell numeric className="hidden lg:table-cell">{fmtPct(it.ratio, 0)}</TableCell>
                    <TableCell numeric className="whitespace-nowrap font-semibold text-primary">
                      {onTrack(it) ? <span className="font-normal text-muted-foreground">{t('inv.keepPrice')}</span> : fmtTry(it.suggested)}
                    </TableCell>
                    <TableCell className="w-40 text-right">
                      {sim?.state === 'done' ? (
                        <span className="text-xs">{t('inv.simResult', { p: fmtPct(sim.p7, 0), d: fmtNum(sim.days, 0) })}</span>
                      ) : (
                        <button type="button" disabled={sim?.state === 'loading'} onClick={(e) => { e.stopPropagation(); simulate(it); }}
                          className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60">
                          {sim?.state === 'loading' ? t('scorer.scoring') : sim?.state === 'error' ? t('common.retry') : t('inv.simulate')}
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <Pager page={q.data.page} pages={Math.max(1, Math.ceil(q.data.total / q.data.pageSize))} busy={q.isFetching}
            onPage={(x) => { setPage(x); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </div>
      )}
      </Panel>
      {car && <VehicleDrawer id={car} onClose={close} />}
    </div>
  );
}
